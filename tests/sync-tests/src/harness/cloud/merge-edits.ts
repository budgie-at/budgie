import { buildTransferFeeEntries } from '@app/transaction/utils/build-transfer-fee-entries.util';
import { buildTransferFormEntries } from '@app/transaction/utils/build-transfer-form-entries.util';
import { withEntryAmount } from '@app/transaction/utils/entry-with-local-id.util';
import { assertStoredBalancesMatchLedger, TestSeedService } from '@budgie-at/test-kit';
import { P2pTransferTitleResolver, RefundConsolidationService, UnconsolidationService } from '@budgie/consolidation';
import { CategorySourceEnum, convertFromMicroUnits, Db, ExternalSourceEnum, PRECISION, TransactionRepository } from '@budgie/contracts';
import {
    AccountArchiveService,
    CategoryService,
    LedgerWorkload,
    TransactionDebtSettlementService,
    TransactionService,
    TransactionTransferService,
    TransferConsolidationService
} from '@budgie/ledger';
import { AccountReissueMergeService, transferConsolidationBankFlowLayer } from '@budgie/sync';
import { expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { readOutboxRows, refreshAllBalances } from './apply-harness';
import { reapplyAutomation, syncIdsOf } from './automation-harness';
import { OPERATED_AT } from './cloud-fixtures';
import { countRows, queryRows } from './share-harness';

import type { DB } from '@budgie/contracts';

export const AMOUNT = 10 * PRECISION;
export const EDITED_AMOUNT = 7 * PRECISION;
export const HOLLOW = `transactions t WHERE t.deleted_at IS NULL AND t.consolidation_type IS NULL AND t.consolidation_parent_transaction_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM transaction_entries e WHERE e.transaction_id = t.id)`;

export interface EditorSaveInterface {
    readonly amounts?: readonly number[];
    readonly category?: string;
    readonly source?: CategorySourceEnum;
    readonly comment?: string;
    readonly account?: string;
}

const LIVE_ENTRIES_OF_DELETED = `transaction_entries e INNER JOIN transactions t ON t.id = e.transaction_id WHERE t.deleted_at IS NOT NULL`;
const LIVE_MERGES = `transactions WHERE consolidation_type IS NOT NULL AND consolidation_parent_transaction_id IS NULL AND deleted_at IS NULL`;

const mergeServices = Layer.mergeAll(
    AccountReissueMergeService.layer.pipe(
        Layer.provide(Layer.succeed(LedgerWorkload, LedgerWorkload.of({ runForeground: effect => effect })))
    ),
    TransactionService.layer,
    TransactionDebtSettlementService.layer,
    TransactionTransferService.layer,
    TransactionRepository.layer,
    CategoryService.layer,
    AccountArchiveService.layer.pipe(Layer.provide(Layer.succeed(LedgerWorkload, LedgerWorkload.of({ runForeground: effect => effect })))),
    TransferConsolidationService.layer.pipe(
        Layer.provide(transferConsolidationBankFlowLayer),
        Layer.provide([
            Layer.succeed(LedgerWorkload, LedgerWorkload.of({ runForeground: effect => effect })),
            Layer.succeed(P2pTransferTitleResolver, (_direction, assetCode) => `P2P ${assetCode}`)
        ])
    ),
    UnconsolidationService.layer,
    RefundConsolidationService.layer
);

export const byExternalId = (externalId: string) => `(SELECT id FROM transactions WHERE external_id = '${externalId}')`;
export const entriesOf = (externalId: string) => `COALESCE(original_transaction_id, transaction_id) = ${byExternalId(externalId)}`;

export const readsOf = (database: DB) => {
    const column = <T extends number | string | null>(text: string) =>
        queryRows<{ readonly value: T }>(database, text).pipe(Effect.map(rows => rows.map(({ value }) => value)));
    const amounts = (externalId: string) =>
        column<number>(`SELECT amount AS value FROM transaction_entries WHERE ${entriesOf(externalId)} AND deleted_at IS NULL ORDER BY 1`);
    const balances = column<number>(`SELECT amount AS value FROM account_balances WHERE amount <> 0 ORDER BY 1`);
    const state = Effect.all({
        balances,
        links: column<string>(
            `SELECT COALESCE(t.external_id, t.title) || ' > ' || COALESCE(p.external_id, p.consolidation_type) AS value
            FROM transactions t INNER JOIN transactions p ON p.id = t.consolidation_parent_transaction_id ORDER BY 1`
        ),
        merges: column<string>(`SELECT consolidation_type AS value FROM ${LIVE_MERGES} ORDER BY 1`),
        pending: countRows(database, 'sync_pending'),
        outbox: readOutboxRows(database),
        hollow: countRows(database, HOLLOW),
        entriesOfDeleted: countRows(database, LIVE_ENTRIES_OF_DELETED)
    });

    return {
        column,
        amounts,
        categories: (externalId: string) =>
            column<string | null>(
                `SELECT c.title || ' ' || e.category_source AS value FROM transaction_entries e LEFT JOIN categories c ON c.id = e.category_id
                WHERE ${entriesOf(externalId)} AND e.deleted_at IS NULL ORDER BY 1`
            ),
        state,
        expectBalances: (expected: readonly number[]) => Effect.map(balances, actual => void expect(actual).toEqual(expected)),
        expectAmounts: (externalId: string, expected: readonly number[]) =>
            Effect.map(amounts(externalId), actual => void expect(actual).toEqual(expected)),
        expectCount: (from: string, expected: number) =>
            Effect.map(countRows(database, from), actual => void expect(actual).toBe(expected)),
        expectState: (expected: Partial<Effect.Success<typeof state>>) =>
            Effect.map(state, actual => void expect(actual).toMatchObject(expected))
    };
};

export const editsOf = (database: DB) => {
    const seed = new TestSeedService(database);
    const refresh = refreshAllBalances(database);
    const run = (text: string, ...params: readonly (string | number)[]) => database.$client.unsafe(text, [...params]);
    const edit = (text: string, ...params: readonly (string | number)[]) => Effect.andThen(run(text, ...params), refresh);
    const idOf = (from: string) =>
        queryRows<{ readonly id: number }>(database, `SELECT id FROM ${from}`).pipe(Effect.map(([row]) => row.id));
    const accountId = (externalId = 'mono-from') => idOf(`accounts WHERE external_id = '${externalId}'`);
    const at = (seconds: number) => new Date(OPERATED_AT.getTime() + seconds * 1000);
    const withServices = <A, E>(effect: Effect.Effect<A, E, Layer.Success<typeof mergeServices> | Db>) =>
        effect.pipe(Effect.provide(mergeServices), Effect.provideService(Db, database));
    const onServices = <A, E>(effect: Effect.Effect<A, E, Layer.Success<typeof mergeServices> | Db>) =>
        withServices(effect).pipe(Effect.tap(assertStoredBalancesMatchLedger(database)));
    const undoById = (id: number) => onServices(Effect.flatMap(TransactionService, service => service.revertConsolidationByUser(id)));

    return {
        seed,
        onServices,
        undoById,
        refresh,
        run,
        edit,
        accountId,
        saveTransfer: Effect.fnUntraced(function* (from: string, to: string, destination?: number) {
            const id = yield* idOf('transactions');
            const accounts = { fromAccountId: yield* accountId(from), toAccountId: yield* accountId(to) };

            yield* onServices(
                Effect.gen(function* () {
                    const [{ entries }] = yield* (yield* TransactionRepository).findByIds([id]);
                    const stored = entries.map(entry => ({ ...entry, amount: convertFromMicroUnits(entry.amount) }));
                    const transfer = { ...accounts, amount: convertFromMicroUnits(AMOUNT) };

                    yield* (yield* TransactionService).updateById(id, {
                        ...accounts,
                        ...(isDefined(destination) && { exchangeRate: AMOUNT / destination }),
                        tagIds: [],
                        entries: [
                            ...buildTransferFormEntries(stored, transfer, convertFromMicroUnits(destination ?? AMOUNT)),
                            ...buildTransferFeeEntries(stored, accounts)
                        ]
                    });
                })
            );
        }),
        bank: (externalId: string, input: { readonly seconds?: number; readonly amount?: number; readonly mcc?: string } = {}) =>
            Effect.gen(function* () {
                const { seconds = 0, amount = AMOUNT, mcc } = input;
                const transaction = { externalId, operatedAt: at(seconds) };
                const mccCategoryId = mcc === undefined ? null : yield* idOf(`mcc_categories WHERE mcc = '${mcc}'`);

                yield* externalId.includes('income')
                    ? seed.bankPairIncome(transaction, { accountId: yield* accountId('mono-to'), amount, mccCategoryId })
                    : seed.bankPairExpense(transaction, { accountId: yield* accountId(), amount, mccCategoryId });
                yield* refresh;
            }),
        convertExpense: (externalId: string, account = 'mono-to') =>
            Effect.gen(function* () {
                const input = {
                    id: yield* idOf(`transactions WHERE external_id = '${externalId}'`),
                    accountId: yield* accountId(account),
                    customExchangeRate: 0,
                    feeEntries: []
                };

                yield* onServices(Effect.flatMap(TransactionTransferService, service => service.convertExpenseToTransfer(input)));
            }),
        convertIncomeAndSaveInForm: (externalId: string, from: string) =>
            Effect.gen(function* () {
                const id = yield* idOf(`transactions WHERE external_id = '${externalId}'`);
                const accountFromId = yield* accountId(from);

                yield* onServices(
                    Effect.gen(function* () {
                        yield* (yield* TransactionTransferService).convertIncomeToTransfer({
                            id,
                            accountId: accountFromId,
                            customExchangeRate: 0,
                            feeEntries: []
                        });
                        const [{ entries }] = yield* (yield* TransactionRepository).findByIds([id]);

                        yield* (yield* TransactionService).updateById(id, {
                            tagIds: [],
                            entries: entries.map(entry => ({ ...entry, amount: convertFromMicroUnits(entry.amount), externalId: null }))
                        });
                    })
                );
            }),
        topUp: Effect.gen(function* () {
            yield* seed.directTransfer({
                exchangeRate: 1,
                operatedAt: new Date('2026-10-01T10:00:00Z'),
                sourceAccountId: yield* accountId(),
                sourceAmount: AMOUNT,
                sourceEntryExchangeRate: 1,
                targetAccountId: yield* accountId('mono-to'),
                targetAmount: AMOUNT,
                toIban: null,
                title: 'Top up'
            });
            yield* edit(`UPDATE transactions SET external_id = 'top-up' WHERE title = 'Top up'`);
        }),
        capture: (seconds: number) =>
            Effect.gen(function* () {
                yield* seed.manualExpense({
                    accountId: yield* accountId(),
                    amount: AMOUNT,
                    operatedAt: at(seconds),
                    title: 'Coffee Shop',
                    externalSource: ExternalSourceEnum.APPLE_PAY_AUTOMATION
                });
                yield* refresh;
            }),
        consolidate: onServices(Effect.flatMap(TransferConsolidationService, service => service.consolidate(null))),
        merge: Effect.flatMap(syncIdsOf(database, 'transactions'), syncIds => reapplyAutomation(database, syncIds)).pipe(
            Effect.andThen(assertStoredBalancesMatchLedger(database))
        ),
        undo: Effect.flatMap(queryRows<{ readonly id: number }>(database, `SELECT id FROM ${LIVE_MERGES}`), merges =>
            Effect.forEach(merges, ({ id }) => undoById(id))
        ),
        undoMergeOf: (externalId: string) =>
            Effect.flatMap(
                idOf(`transactions WHERE id = (SELECT COALESCE(consolidation_parent_transaction_id, id)
                    FROM transactions WHERE external_id = '${externalId}')`),
                undoById
            ),
        unmerge: (syncId: string) =>
            Effect.flatMap(idOf(`transactions WHERE sync_id = '${syncId}'`), id =>
                onServices(Effect.flatMap(UnconsolidationService, service => service.unconsolidateById(id)))
            ),
        forgetUndo: run('DELETE FROM transaction_rejected_groups'),
        mergeRefund: (expense = 'rf-expense', refund = 'rf-refund-0') =>
            Effect.gen(function* () {
                const expenseTransactionId = yield* idOf(`transactions WHERE external_id = '${expense}'`);
                const refundIncomeTransactionId = yield* idOf(`transactions WHERE external_id = '${refund}'`);

                yield* onServices(
                    Effect.flatMap(RefundConsolidationService, service =>
                        service.convertToRefund({ expenseTransactionId, refundIncomeTransactionId })
                    )
                );
            }),
        absorb: (survivor: string, source: string, type: 'REFUND' | 'MANUAL_EXPENSE_DUPLICATE') =>
            Effect.gen(function* () {
                const survivorId = byExternalId(survivor);

                yield* run(`UPDATE transactions SET consolidation_type = '${type}' WHERE id = ${survivorId}`);
                yield* run(
                    `UPDATE transaction_entries SET original_transaction_id = transaction_id, transaction_id = ${survivorId}
                    WHERE transaction_id = ${byExternalId(source)}`
                );
                yield* edit(`UPDATE transactions SET consolidation_parent_transaction_id = ${survivorId} WHERE external_id = ?`, source);
            }),
        insertMerge: (syncId: string, from: string, to: string, createdAt = new Date()) =>
            Effect.gen(function* () {
                const sources = [byExternalId(from), byExternalId(to)];
                const merged = `(SELECT id FROM transactions WHERE sync_id = '${syncId}')`;

                yield* run(
                    `INSERT INTO transactions (sync_id, sync_zone, type, title, operated_at, created_at, exchange_rate, consolidation_type,
                        from_account_id, to_account_id)
                    SELECT '${syncId}', sync_zone, 'TRANSFER', 'merged', operated_at, ${Math.floor(createdAt.getTime() / 1000)}, 1,
                        'TRANSFER_PAIR', from_account_id, (SELECT to_account_id FROM transactions WHERE id = ${sources[1]})
                    FROM transactions WHERE id = ${sources[0]}`
                );
                yield* run(
                    `INSERT INTO transaction_entries (sync_id, sync_zone, type, account_id, transaction_id, amount, exchange_rate)
                    SELECT '${syncId}-' || type, sync_zone, type, account_id, ${merged}, amount, 1 FROM transaction_entries
                    WHERE original_transaction_id IS NULL
                        AND ((transaction_id = ${sources[0]} AND type = 'CREDIT') OR (transaction_id = ${sources[1]} AND type = 'DEBIT'))`
                );
                yield* run(
                    `UPDATE transaction_entries SET original_transaction_id = transaction_id, transaction_id = ${merged}
                    WHERE transaction_id IN (${sources.join(',')}) AND original_transaction_id IS NULL`
                );
                yield* edit(`UPDATE transactions SET consolidation_parent_transaction_id = ${merged} WHERE id IN (${sources.join(',')})`);
            }),
        remove: (externalId: string, how: 'soft' | 'hard' = 'soft') =>
            how === 'hard'
                ? edit('DELETE FROM transactions WHERE external_id = ?', externalId)
                : Effect.flatMap(idOf(`transactions WHERE external_id = '${externalId}'`), id =>
                      onServices(Effect.flatMap(TransactionService, service => service.deleteById(id)))
                  ),
        archive: (externalId: string) =>
            Effect.flatMap(accountId(externalId), id =>
                onServices(Effect.flatMap(AccountArchiveService, service => service.archiveById(id)))
            ),
        external: (externalId: string) =>
            Effect.flatMap(accountId(externalId), id =>
                onServices(Effect.flatMap(AccountArchiveService, service => service.markExternalById(id)))
            ),
        restore: (externalId: string) =>
            Effect.flatMap(accountId(externalId), id =>
                onServices(Effect.flatMap(AccountArchiveService, service => service.restoreById(id)))
            ),
        deleteAccount: (externalId: string) =>
            Effect.flatMap(accountId(externalId), id =>
                onServices(Effect.flatMap(AccountArchiveService, service => service.deleteById(id)))
            ),
        openAccount: (externalId: string, instrumentCode?: string) =>
            run(
                `INSERT INTO accounts (title, type, instrument_id, external_id, icon, is_active, sync_id, sync_zone, nature)
                SELECT ?1, type, COALESCE((SELECT id FROM instruments WHERE code = ?2), instrument_id), ?1, icon, is_active, ?1, sync_zone, nature FROM accounts
                ORDER BY external_id = 'mono-from' DESC, sync_zone = 'personal' DESC, id LIMIT 1`,
                externalId,
                instrumentCode ?? ''
            ),
        reissue: (from: string, to: string) =>
            Effect.gen(function* () {
                const ids = [yield* accountId(to), yield* accountId(from)];

                yield* run('UPDATE transactions SET from_account_id = ?1 WHERE from_account_id = ?2', ...ids);
                yield* run('UPDATE transactions SET to_account_id = ?1 WHERE to_account_id = ?2', ...ids);
                yield* edit('UPDATE transaction_entries SET account_id = ?1 WHERE account_id = ?2', ...ids);
            }),
        replaceAccount: (from: string, to: string) =>
            Effect.gen(function* () {
                for (const syncId of [from, to]) {
                    const id = yield* idOf(`accounts WHERE sync_id = '${syncId}'`);

                    yield* run("UPDATE accounts SET iban = 'UA213223130000026007233566001' WHERE id = ?", id);
                    yield* run('DELETE FROM bank_syncs WHERE account_id = ?', id);
                    yield* seed.sync({ accountId: id });
                }

                const count = yield* onServices(Effect.flatMap(AccountReissueMergeService, service => service.mergeReissuedAccounts()));

                yield* run('UPDATE accounts SET iban = NULL');

                return count;
            }),
        deleteCategory: (title: string) =>
            Effect.flatMap(idOf(`categories WHERE title = '${title}'`), id =>
                onServices(Effect.flatMap(CategoryService, service => service.deleteById(id)))
            ),
        mergeCategory: (from: string, to: string) =>
            Effect.gen(function* () {
                const ids = [yield* idOf(`categories WHERE title = '${from}'`), yield* idOf(`categories WHERE title = '${to}'`)] as const;

                yield* onServices(Effect.flatMap(CategoryService, service => service.mergeInto(...ids)));
            }),
        move: (externalId: string, to: string) =>
            Effect.flatMap(accountId(to), id =>
                edit(`UPDATE transaction_entries SET account_id = ? WHERE transaction_id = ${byExternalId(externalId)}`, id).pipe(
                    Effect.andThen(edit(`UPDATE transactions SET from_account_id = ? WHERE external_id = ?`, id, externalId))
                )
            ),
        moveIncome: (externalId: string, to: string) =>
            Effect.gen(function* () {
                const id = yield* idOf(`transactions WHERE external_id = '${externalId}'`);
                const toAccountId = yield* accountId(to);

                yield* onServices(
                    Effect.gen(function* () {
                        const [{ entries }] = yield* (yield* TransactionRepository).findByIds([id]);

                        yield* (yield* TransactionService).updateById(id, {
                            toAccountId,
                            tagIds: [],
                            entries: entries.map(entry => ({
                                ...entry,
                                accountId: toAccountId,
                                amount: convertFromMicroUnits(entry.amount)
                            }))
                        });
                    })
                );
            }),
        removeNamed: (name: string) =>
            Effect.flatMap(idOf(`transactions WHERE COALESCE(external_id, title) = '${name}'`), id =>
                onServices(Effect.flatMap(TransactionService, service => service.deleteById(id)))
            ),
        comment: (externalId: string) => run(`UPDATE transactions SET comment = 'lunch' WHERE external_id = ?`, externalId),
        editQuotedAmount: Effect.gen(function* () {
            const id = yield* idOf('transactions');

            yield* onServices(
                Effect.gen(function* () {
                    const [{ entries }] = yield* (yield* TransactionRepository).findByIds([id]);
                    const [entry] = entries;
                    const edited = withEntryAmount({ ...entry, amount: convertFromMicroUnits(entry.amount) }, 7);

                    expect(entry.quotedAmount).toBe(AMOUNT);
                    yield* (yield* TransactionService).updateById(id, { entries: [edited], tagIds: [] });
                })
            );
        }),
        editAmount: (externalId: string, amount = EDITED_AMOUNT) =>
            edit(`UPDATE transaction_entries SET amount = ? WHERE ${entriesOf(externalId)}`, amount),
        save: (
            externalId: string,
            { amounts, category, source = CategorySourceEnum.USER, comment, account }: EditorSaveInterface,
            seconds: number
        ) =>
            Effect.gen(function* () {
                const id = yield* idOf(`transactions WHERE external_id = '${externalId}'`);
                const toAccountId = isDefined(account) ? yield* accountId(account) : null;
                const categoryId = isDefined(category) ? yield* idOf(`categories WHERE title = '${category}'`) : null;

                yield* onServices(
                    Effect.gen(function* () {
                        const repository = yield* TransactionRepository;
                        const service = yield* TransactionService;
                        const { entries, ...existing } = yield* Effect.fromNullishOr(yield* repository.getByIdWithEntries(id));
                        const own = entries.filter(entry => !isDefined(entry.originalTransactionId));

                        yield* service.updateById(id, {
                            ...existing,
                            comment: comment ?? existing.comment,
                            ...(isDefined(toAccountId) && { fromAccountId: toAccountId }),
                            tagIds: [],
                            entries: (amounts ?? own.map(entry => convertFromMicroUnits(entry.amount))).map((amount, index) => ({
                                ...(own[index] ?? own[0]),
                                amount,
                                ...(isDefined(toAccountId) && { accountId: toAccountId }),
                                ...(isDefined(categoryId) && { categoryId, categorySource: source })
                            }))
                        });
                    })
                );
                yield* run(
                    `UPDATE transaction_entries SET created_at = created_at + ${seconds}, updated_at = updated_at + ${seconds}
                    WHERE transaction_id = ${id} AND original_transaction_id IS NULL`
                );
            }),
        split: (externalId: string, amounts: readonly number[]) =>
            Effect.gen(function* () {
                const [entry] = yield* queryRows<{
                    readonly accountId: number;
                    readonly categoryId: number;
                    readonly categorySource: string;
                    readonly type: string;
                }>(
                    database,
                    `SELECT account_id AS accountId, COALESCE(category_id, 0) AS categoryId,
                        category_source AS categorySource, type FROM transaction_entries WHERE ${entriesOf(externalId)}`
                );

                yield* run(`DELETE FROM transaction_entries WHERE ${entriesOf(externalId)}`);

                for (const [index, amount] of amounts.entries()) {
                    yield* run(
                        `INSERT INTO transaction_entries (sync_id, sync_zone, type, account_id, transaction_id, amount, category_id,
                            category_source)
                        SELECT 'split-${externalId}-${amounts.length}-${index}', sync_zone, ?, ?, id, ?, NULLIF(?, 0), ? FROM transactions WHERE external_id = ?`,
                        entry.type,
                        entry.accountId,
                        amount * PRECISION,
                        entry.categoryId,
                        entry.categorySource,
                        externalId
                    );
                }

                yield* refresh;
            }),
        forgetUpload: Effect.andThen(
            run(`DELETE FROM sync_record WHERE record_type = 'Transaction'`),
            run(
                `INSERT OR REPLACE INTO sync_outbox (record_type, sync_zone, sync_id, operation, changed_columns)
                SELECT 'Transaction', sync_zone, sync_id, 'SAVE',
                    '["comment","consolidation_parent_transaction_id","consolidation_type","title","transaction_entries","type"]'
                FROM transactions`
            )
        )
    };
};

export const nestInNewMerge = ({ run, consolidate }: Pick<ReturnType<typeof editsOf>, 'run' | 'consolidate'>) =>
    Effect.all([
        run(`UPDATE transactions SET external_id = 'legacy' WHERE deleted_at IS NULL AND consolidation_type = 'TRANSFER_PAIR'`),
        consolidate,
        run(`UPDATE transactions SET external_id = NULL WHERE external_id = 'legacy'`)
    ]);
