import {
    AccountTypeEnum,
    DebtEventDirectionEnum,
    DebtEventEntityTable,
    DebtEventSourceEnum,
    SyncOutboxEntityTable,
    SyncOutboxOperationEnum,
    TransactionConsolidationTypeEnum,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    convertToMicroUnits
} from '@budgie/contracts';
import { AccountArchiveService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import { sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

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

const seedTransferPairs = Effect.gen(function* () {
    const sender = yield* seedBankSyncAccount('Sender', null, 'UA-PAIRS-SENDER');
    const receiver = yield* seedBankSyncAccount('Receiver', null, 'UA-PAIRS-RECEIVER');
    const expenses = yield* Effect.forEach(
        Array.from({ length: 27 }, (_, index) => index + 1),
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
            const { sender, receiver, pairs, merges, total } = yield* seedTransferPairs;
            yield* testDb.delete(SyncOutboxEntityTable);
            yield* archive.archiveById(sender.id);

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

    it.effect('keeps each debt tombstone with its transfer when the queue starts empty', () =>
        Effect.gen(function* () {
            const archive = yield* AccountArchiveService;
            const { sender, merges } = yield* seedTransferPairs;
            const debt = yield* seed.account({ title: 'Loan', type: AccountTypeEnum.DEBT });
            yield* testDb.insert(DebtEventEntityTable).values(
                merges.map(merge => ({
                    debtAccountId: debt.id,
                    transactionId: merge.id,
                    syncId: `debt-${merge.id}`,
                    direction: DebtEventDirectionEnum.OPEN,
                    source: DebtEventSourceEnum.TRANSFER,
                    amount: convertToMicroUnits(1)
                }))
            );
            yield* testDb.delete(SyncOutboxEntityTable);
            yield* archive.archiveById(sender.id);

            const pending = yield* testDb.select().from(SyncOutboxEntityTable).orderBy(SyncOutboxEntityTable.id);
            for (const merge of merges) {
                const mergeIndex = pending.findIndex(record => record.syncId === merge.syncId);
                expect(pending[mergeIndex + 2]).toMatchObject({ syncId: `debt-${merge.id}`, operation: SyncOutboxOperationEnum.DELETE });
            }
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('rolls back the restored entries and queued edits if deleting the account fails', () =>
        Effect.gen(function* () {
            const archive = yield* AccountArchiveService;
            const { sender, receiver, total } = yield* seedTransferPairs;
            const before = yield* snapshot;
            yield* testDb.run(
                sql.raw("CREATE TRIGGER fail_delete BEFORE DELETE ON accounts BEGIN SELECT RAISE(ABORT, 'interrupted'); END")
            );
            yield* archive.deleteById(sender.id).pipe(Effect.flip);
            yield* testDb.run(sql.raw('DROP TRIGGER fail_delete'));

            expect(yield* snapshot).toEqual(before);
            yield* assertStoredBalancesMatchLedger(testDb);
            yield* archive.deleteById(sender.id);
            expect(yield* fetchAccountBalance(receiver.id)).toBe(total);
            expect(yield* fetchCachedBalanceAmount(receiver.id)).toBe(total);
        }).pipe(Effect.provide(TestLayer))
    );
});
