import { DatabaseSync } from 'node:sqlite';

import { UnconsolidationService } from '@budgie/consolidation';
import {
    AccountEntityTable,
    AccountTypeEnum,
    Db,
    DebtEventDirectionEnum,
    DebtEventEntityTable,
    DebtEventSourceEnum,
    SyncOutboxEntityTable,
    SyncOutboxOperationEnum,
    TransactionConsolidationTypeEnum,
    TransactionConsolidationRepository,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionRepository,
    TransactionTagsEntityTable,
    convertToMicroUnits
} from '@budgie/contracts';
import { AccountArchiveService } from '@budgie/ledger';
import { describe, expect, it, vi } from '@effect/vitest';
import { and, eq, inArray, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import {
    TestLayer,
    assertStoredBalancesMatchLedger,
    consolidateTransfers,
    fetchAccountBalance,
    fetchCachedBalanceAmount,
    fetchExpenseEntries,
    seed,
    seedBankPair,
    seedBankSyncAccount,
    testDb,
    testQueryService
} from '../../harness';

const seedTransferPairs = Effect.fnUntraced(function* (count: number) {
    const sender = yield* seedBankSyncAccount('Sender', null, 'UA-PAIRS-SENDER');
    const receiver = yield* seedBankSyncAccount('Receiver', null, 'UA-PAIRS-RECEIVER');
    const expenses = yield* Effect.forEach(
        Array.from({ length: count }, (_, index) => index + 1),
        day =>
            Effect.gen(function* () {
                const operatedAt = new Date(Date.UTC(2026, 2, day));
                const amount = convertToMicroUnits(day);
                const expense = yield* seedBankPair.expense(
                    { externalId: `sent-${day}`, operatedAt },
                    { accountId: sender.id, amount, toIban: receiver.iban }
                );

                return { day, operatedAt, expense, amount };
            })
    );
    const pairs = yield* Effect.forEach(expenses, ({ day, operatedAt, expense, amount }) =>
        Effect.gen(function* () {
            const income = yield* seedBankPair.income({ externalId: `received-${day}`, operatedAt }, { accountId: receiver.id, amount });

            return { expense, income, amount };
        })
    );

    yield* consolidateTransfers;
    const merges = yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR);
    expect(merges).toHaveLength(pairs.length);

    return { sender, receiver, pairs, merges, total: pairs.reduce((total, pair) => total + pair.amount, 0) };
});

const attachDebts = Effect.fnUntraced(function* (transactionIds: readonly number[]) {
    const debt = yield* seed.account({ title: 'Loan', type: AccountTypeEnum.DEBT });
    yield* testDb.insert(DebtEventEntityTable).values(
        transactionIds.map(transactionId => ({
            debtAccountId: debt.id,
            transactionId,
            syncId: `debt-${transactionId}`,
            direction: DebtEventDirectionEnum.OPEN,
            source: DebtEventSourceEnum.TRANSFER,
            amount: convertToMicroUnits(1)
        }))
    );
});

const snapshot = Effect.gen(function* () {
    return {
        transactions: yield* testDb.select().from(TransactionEntityTable).orderBy(TransactionEntityTable.id),
        entries: yield* testDb.select().from(TransactionEntryEntityTable).orderBy(TransactionEntryEntityTable.id),
        pending: yield* testDb.select().from(SyncOutboxEntityTable).orderBy(SyncOutboxEntityTable.id)
    };
});

describe('account/unconsolidate-transfer-pairs', () => {
    it.effect('restores the original legs across batches and queues each removed merge for deletion', () =>
        Effect.gen(function* () {
            const archive = yield* AccountArchiveService;
            const { sender, receiver, pairs, merges, total } = yield* seedTransferPairs(27);
            const tag = yield* seed.tag('Trip');
            yield* seed.transactionTag(merges[0].id, tag.id);
            yield* seed.transactionTag(merges[1].id, tag.id);
            expect(yield* testDb.select().from(TransactionTagsEntityTable)).toHaveLength(2);
            yield* testDb.delete(SyncOutboxEntityTable);
            yield* testDb.run(
                sql.raw(`CREATE TRIGGER verify_tags BEFORE DELETE ON transactions
                WHEN EXISTS (SELECT 1 FROM transaction_tags WHERE transaction_id = OLD.id)
                BEGIN SELECT RAISE(ABORT, 'tags still attached'); END`)
            );
            yield* archive.archiveById(sender.id).pipe(Effect.ensuring(testDb.run(sql.raw('DROP TRIGGER verify_tags')).pipe(Effect.orDie)));
            expect(yield* testDb.select().from(TransactionTagsEntityTable)).toEqual([]);

            expect(yield* fetchAccountBalance(receiver.id)).toBe(total);
            expect(yield* fetchCachedBalanceAmount(receiver.id)).toBe(total);
            expect(yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR)).toEqual([]);
            const pending = yield* testDb.select().from(SyncOutboxEntityTable).orderBy(SyncOutboxEntityTable.id);
            for (const merge of merges) {
                expect(pending.find(record => record.syncId === merge.syncId)?.operation).toBe(SyncOutboxOperationEnum.DELETE);
            }
            for (const { expense, income, amount } of pairs) {
                const expenseIndex = pending.findIndex(record => record.syncId === expense.syncId);
                expect(pending[expenseIndex + 1].operation).toBe(SyncOutboxOperationEnum.DELETE);
                expect(pending[expenseIndex + 2]).toMatchObject({ syncId: income.syncId, operation: SyncOutboxOperationEnum.SAVE });
                expect(yield* fetchExpenseEntries(income.id)).toMatchObject([{ amount, originalTransactionId: null, deletedAt: null }]);
                const sent = yield* fetchExpenseEntries(expense.id);
                expect(sent).toMatchObject([{ amount, originalTransactionId: null }]);
                expect(sent[0].deletedAt).toBeInstanceOf(Date);
            }

            yield* archive.restoreById(sender.id);
            expect(yield* fetchAccountBalance(sender.id)).toBe(-total);
            expect(yield* fetchCachedBalanceAmount(sender.id)).toBe(-total);
            yield* assertStoredBalancesMatchLedger(testDb);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('archives both sides inside an integration and restores transfers to another bank', () =>
        Effect.gen(function* () {
            const archive = yield* AccountArchiveService;
            const { sender, receiver, total } = yield* seedTransferPairs(27);
            const integration = yield* seed.bankIntegration();
            const ids = [sender.id, receiver.id];
            yield* testDb.update(AccountEntityTable).set({ integrationId: integration.id }).where(inArray(AccountEntityTable.id, ids));
            const outside = yield* seedBankSyncAccount('Outside', null, 'UA-OUTSIDE');
            const amount = convertToMicroUnits(50);
            const operatedAt = new Date(2026, 3, 1);
            yield* seedBankPair.expense(
                { externalId: 'sent-outside', operatedAt },
                { accountId: receiver.id, amount, toIban: outside.iban }
            );
            yield* seedBankPair.income({ externalId: 'received-outside', operatedAt }, { accountId: outside.id, amount });
            yield* consolidateTransfers;
            expect(yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR)).toHaveLength(28);
            expect(yield* archive.archiveByIntegrationId(integration.id)).toEqual(ids);
            expect(yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR)).toEqual([]);
            expect(yield* fetchCachedBalanceAmount(outside.id)).toBe(amount);
            yield* assertStoredBalancesMatchLedger(testDb);
            yield* Effect.forEach(ids, id => archive.restoreById(id));
            expect(yield* fetchCachedBalanceAmount(sender.id)).toBe(-total);
            expect(yield* fetchCachedBalanceAmount(receiver.id)).toBe(total - amount);
            expect(yield* fetchCachedBalanceAmount(outside.id)).toBe(amount);
            yield* assertStoredBalancesMatchLedger(testDb);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps each debt tombstone with its transfer when the queue starts empty', () =>
        Effect.gen(function* () {
            const archive = yield* AccountArchiveService;
            const { sender, merges } = yield* seedTransferPairs(27);
            yield* attachDebts(merges.map(merge => merge.id));
            yield* testDb.delete(SyncOutboxEntityTable);
            yield* archive.archiveById(sender.id);

            const pending = yield* testDb.select().from(SyncOutboxEntityTable).orderBy(SyncOutboxEntityTable.id);
            for (const merge of merges) {
                const mergeIndex = pending.findIndex(record => record.syncId === merge.syncId);
                expect(pending[mergeIndex + 2]).toMatchObject({ syncId: `debt-${merge.id}`, operation: SyncOutboxOperationEnum.DELETE });
            }
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('batches independent pairs alongside a debt-linked group when marking the sender external', () =>
        Effect.gen(function* () {
            const archive = yield* AccountArchiveService;
            const { sender, receiver, total, pairs, merges } = yield* seedTransferPairs(50);
            const [linked] = merges;
            yield* attachDebts([linked.id]);
            yield* testDb.delete(SyncOutboxEntityTable);

            const statements = vi.spyOn(DatabaseSync.prototype, 'prepare');
            const { restored, statementCount } = yield* archive.markExternalById(sender.id).pipe(
                Effect.map(ids => ({ restored: ids, statementCount: statements.mock.calls.length })),
                Effect.ensuring(Effect.sync(() => void statements.mockRestore()))
            );

            expect(statementCount).toBeLessThan(3 * pairs.length);
            expect(restored).toEqual(pairs.map(pair => pair.income.id));
            const [external] = yield* testDb.select().from(AccountEntityTable).where(eq(AccountEntityTable.id, sender.id));
            expect(external.isExternal).toBe(true);
            expect(external.deletedAt).toBeInstanceOf(Date);
            expect(yield* fetchCachedBalanceAmount(receiver.id)).toBe(total);
            const pending = yield* testDb.select().from(SyncOutboxEntityTable).orderBy(SyncOutboxEntityTable.id);
            const linkedIndex = pending.findIndex(record => record.syncId === linked.syncId);
            expect(pending[linkedIndex]).toMatchObject({ operation: SyncOutboxOperationEnum.DELETE });
            expect(pending[linkedIndex + 2]).toMatchObject({ syncId: `debt-${linked.id}`, operation: SyncOutboxOperationEnum.DELETE });
            yield* assertStoredBalancesMatchLedger(testDb);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('matches individual undo around live and archived debts, an unsynced leg and a nested source', () =>
        Effect.gen(function* () {
            const service = yield* UnconsolidationService;
            const repository = yield* TransactionRepository;
            const { sender, pairs } = yield* seedTransferPairs(26);
            const merges = yield* (yield* TransactionConsolidationRepository).findActiveAutoConsolidatedByAccountIds([sender.id]);
            const [archivedTransaction, unsynced, nested, plain, liveMoved, archivedGenerated] = merges;
            const [liveGenerated, archivedMoved] = merges.slice(24);
            const entryDebts = [liveMoved, archivedGenerated, liveGenerated, archivedMoved];
            yield* attachDebts([archivedTransaction.id, ...entryDebts.map(merge => merge.id)]);
            yield* testDb
                .update(DebtEventEntityTable)
                .set({ deletedAt: new Date(2026, 2, 15) })
                .where(inArray(DebtEventEntityTable.transactionId, [archivedTransaction.id, archivedMoved.id, archivedGenerated.id]));
            const expectedLinks = new Map<string, number | null>();
            for (const merge of entryDebts) {
                const moved = merge === liveMoved || merge === archivedMoved;
                const [entry] = (yield* fetchExpenseEntries(merge.id)).filter(item => isDefined(item.originalTransactionId) === moved);
                expectedLinks.set(`debt-${merge.id}`, moved ? entry.id : null);
                yield* testDb
                    .update(DebtEventEntityTable)
                    .set({ transactionId: null, transactionEntryId: entry.id })
                    .where(eq(DebtEventEntityTable.transactionId, merge.id));
            }
            const [leg] = yield* fetchExpenseEntries(unsynced.id);
            yield* testDb.update(TransactionEntryEntityTable).set({ syncId: null }).where(eq(TransactionEntryEntityTable.id, leg.id));
            yield* testDb
                .update(TransactionEntityTable)
                .set({ consolidationType: TransactionConsolidationTypeEnum.MANUAL_EXPENSE_DUPLICATE })
                .where(
                    and(
                        eq(TransactionEntityTable.consolidationParentTransactionId, nested.id),
                        eq(TransactionEntityTable.fromAccountId, sender.id)
                    )
                );
            for (const merge of [...entryDebts, archivedTransaction, unsynced, nested]) {
                expect(yield* repository.areIndependentTransferPairs([merge.id, plain.id])).toBe(false);
            }
            expect(yield* repository.areIndependentTransferPairs(merges.slice(6, 24).map(merge => merge.id))).toBe(true);
            yield* testDb.delete(SyncOutboxEntityTable);
            const undo = Effect.fnUntraced(function* (excludedAccountId?: number) {
                const impact = yield* service.unconsolidateAllNested(Effect.succeed(merges), excludedAccountId);
                const { transactions, entries, pending } = yield* snapshot;
                if (excludedAccountId === sender.id) {
                    expect(impact.restoredTransactionIds).toEqual(pairs.map(pair => pair.income.id));
                }

                return {
                    accounts: impact.affectedAccountIds,
                    transactions: transactions.map(transaction => ({ ...transaction, updatedAt: null })),
                    entries: entries.map(item => ({ ...item, updatedAt: null })),
                    debts: yield* testDb.select().from(DebtEventEntityTable),
                    pending: pending.map(record => ({ ...record, id: null, createdAt: null }))
                };
            });
            yield* testDb.run(sql.raw('SAVEPOINT reference'));
            const expected = yield* undo();
            yield* testDb.run(sql.raw('ROLLBACK TO reference'));
            yield* testDb.run(sql.raw('RELEASE reference'));
            const actual = yield* undo(sender.id);
            expect(actual).toEqual(expected);
            expect(new Map(actual.debts.map(debt => [debt.syncId, debt.transactionEntryId]))).toEqual(expectedLinks);
            expect(yield* testDb.$client.unsafe('PRAGMA foreign_key_check')).toEqual([]);
        }).pipe(
            effect => Db.transaction(effect),
            Effect.provide([TransactionConsolidationRepository.layer, TransactionRepository.layer, UnconsolidationService.layer, TestLayer])
        )
    );

    it.effect.each([2, 6])('rolls back a direct account batch interrupted after moving the original entries for %i pairs', count =>
        Effect.gen(function* () {
            const service = yield* UnconsolidationService;
            const { sender, merges } = yield* seedTransferPairs(count);
            if (count === 6) {
                yield* attachDebts([merges[5].id]);
            }
            yield* testDb.delete(SyncOutboxEntityTable);
            const before = yield* snapshot;
            yield* testDb.run(
                sql.raw(
                    "CREATE TRIGGER fail_clear BEFORE UPDATE OF consolidation_parent_transaction_id ON transactions WHEN NOT EXISTS (SELECT 1 FROM transaction_entries WHERE original_transaction_id IS NOT NULL) BEGIN SELECT RAISE(ABORT, 'interrupted'); END"
                )
            );
            const undo = service.unconsolidateAllNested(Effect.succeed(merges), sender.id);
            yield* undo.pipe(Effect.flip, Effect.ensuring(testDb.run(sql.raw('DROP TRIGGER fail_clear')).pipe(Effect.orDie)));

            expect(yield* snapshot).toEqual(before);
            yield* assertStoredBalancesMatchLedger(testDb);
            yield* undo;
            expect(yield* testQueryService.fetchCanonicalsOfType(TransactionConsolidationTypeEnum.TRANSFER_PAIR)).toEqual([]);
            yield* assertStoredBalancesMatchLedger(testDb);
        }).pipe(Effect.provide([UnconsolidationService.layer, TestLayer]))
    );

    it.effect('keeps an external transfer when undoing it alongside a generated pair', () =>
        Effect.gen(function* () {
            const archive = yield* AccountArchiveService;
            const { sender, receiver, merges, total } = yield* seedTransferPairs(2);
            const [retained, generated] = merges;
            const [retainedEntry] = yield* fetchExpenseEntries(retained.id);
            yield* testDb
                .update(TransactionEntityTable)
                .set({ externalId: 'bank-transfer' })
                .where(eq(TransactionEntityTable.id, retained.id));
            yield* archive.archiveById(sender.id);

            expect(yield* testQueryService.fetchTransactionById(retained.id)).toMatchObject({
                externalId: 'bank-transfer',
                consolidationType: null,
                deletedAt: null
            });
            expect(yield* testQueryService.findTransactionById(generated.id)).toBeUndefined();
            expect(yield* fetchCachedBalanceAmount(receiver.id)).toBe(total + retainedEntry.amount);
            yield* assertStoredBalancesMatchLedger(testDb);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('rolls back the restored entries and queued edits if deleting the account fails', () =>
        Effect.gen(function* () {
            const archive = yield* AccountArchiveService;
            const { sender, receiver, total } = yield* seedTransferPairs(27);
            const before = yield* snapshot;
            yield* testDb.run(
                sql.raw("CREATE TRIGGER fail_delete BEFORE DELETE ON accounts BEGIN SELECT RAISE(ABORT, 'interrupted'); END")
            );
            yield* archive
                .deleteById(sender.id)
                .pipe(Effect.flip, Effect.ensuring(testDb.run(sql.raw('DROP TRIGGER fail_delete')).pipe(Effect.orDie)));

            expect(yield* snapshot).toEqual(before);
            yield* assertStoredBalancesMatchLedger(testDb);
            yield* archive.deleteById(sender.id);
            expect(yield* fetchAccountBalance(receiver.id)).toBe(total);
            expect(yield* fetchCachedBalanceAmount(receiver.id)).toBe(total);
        }).pipe(Effect.provide(TestLayer))
    );
});
