import { DatabaseSync } from 'node:sqlite';

import {
    AccountDebtTypeEnum,
    AccountEntityTable,
    AccountTypeEnum,
    BANK_FEE_CATEGORY_ID,
    CategorySourceEnum,
    DebtEventEntityTable,
    ExternalSourceEnum,
    PRECISION,
    SyncOutboxEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    TransactionUpdatedByEnum
} from '@budgie/contracts';
import {
    AccountBalanceIncrementalService,
    TransactionDebtSettlementService,
    TransactionImportService,
    TransactionService,
    TransferConsolidationService
} from '@budgie/ledger';
import { describe, expect, it, vi } from '@effect/vitest';
import { asc, eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Struct from 'effect/Struct';

import { fetchAccountBalance, requireInstrument, seed, testDb, TestLayer, testQueryService } from '../../harness';
import { seedTransferAccountsAt } from '../../harness/consolidation/seed-transfer-accounts-at';
import { seedHistoricalRate } from '../../harness/seed/seed-historical-rate';

import type { TransactionCreateInputInterface } from '@budgie/contracts';

const ROW_COUNT = 40;
const OPERATED_AT = new Date('2026-06-15T12:00:00Z');

const buildInput = (accountId: number, index: number): TransactionCreateInputInterface => {
    const externalId = `row-${index}`;
    const entry = { accountId, categoryId: null, categorySource: CategorySourceEnum.USER, mccCategoryId: null, exchangeRate: 1 };

    return {
        amount: 10 + index,
        title: `Merchant ${index}`,
        comment: '',
        type: TransactionTypeEnum.EXPENSE,
        exchangeRate: 1,
        operatedAt: OPERATED_AT,
        externalId,
        externalSource: ExternalSourceEnum.ERSTE,
        updatedBy: null,
        fromAccountId: accountId,
        toAccountId: null,
        tagIds: [],
        entries: [
            { ...entry, type: TransactionEntryTypeEnum.CREDIT, amount: 10 + index, externalId, toIban: null },
            {
                ...entry,
                type: TransactionEntryTypeEnum.FEE,
                amount: 1,
                categoryId: BANK_FEE_CATEGORY_ID,
                categorySource: CategorySourceEnum.FEE,
                externalId: `${externalId}:fee`
            }
        ]
    };
};

const fetchTransactions = testDb.select().from(TransactionEntityTable).orderBy(asc(TransactionEntityTable.id));
const fetchEntries = testDb.select().from(TransactionEntryEntityTable).orderBy(asc(TransactionEntryEntityTable.id));

const importInputs = Effect.fnUntraced(function* (inputs: TransactionCreateInputInterface[], batchSize: number = 500) {
    const importService = yield* TransactionImportService;
    const known = (yield* fetchTransactions).map(({ externalId, id }): [string, number] => [externalId ?? '', id]);

    return yield* importService.bulkUpsertPreparedImported(importService.prepareImportedInputs(inputs, new Map(known)), { batchSize });
});

const importRows = Effect.fnUntraced(function* (count: number, instrumentId: number = 1) {
    const account = yield* seed.account({ externalSource: ExternalSourceEnum.ERSTE, instrumentId });
    const inputs = Array.from({ length: count }, (_row, index) => buildInput(account.id, index));

    yield* importInputs(inputs);
    yield* testDb.update(TransactionEntityTable).set({ needsEmbedding: false });
    yield* testDb.delete(SyncOutboxEntityTable);

    return { account, inputs, entries: yield* fetchEntries, transactions: yield* fetchTransactions };
});

const countWrites = Effect.fnUntraced(function* <A, E, R>(effect: Effect.Effect<A, E, R>) {
    const prepare = vi.spyOn(DatabaseSync.prototype, 'prepare');

    yield* effect;

    const writes = prepare.mock.calls.filter(([statement]) => /^\s*(insert|update|delete)\b/iu.test(statement)).length;
    prepare.mockRestore();

    return writes;
});

const fetchQueued = testDb.select().from(SyncOutboxEntityTable);

const attachToDebt = Effect.fnUntraced(function* (transactionId: number, instrumentId: number) {
    const debtAccount = yield* seed.account({
        type: AccountTypeEnum.DEBT,
        debtType: AccountDebtTypeEnum.BORROW,
        instrumentId
    });

    yield* (yield* TransactionDebtSettlementService).attach({ transactionId, debtAccountId: debtAccount.id });
});

const fetchDebtEvent = Effect.fnUntraced(function* (transactionId: number) {
    const [debtEvent] = yield* testDb.select().from(DebtEventEntityTable).where(eq(DebtEventEntityTable.transactionId, transactionId));

    return debtEvent;
});

const changeAmount = (input: TransactionCreateInputInterface, amount: number): TransactionCreateInputInterface => ({
    ...input,
    amount,
    entries: input.entries.map((entry, index) => (index === 0 ? { ...entry, amount } : entry))
});

const CORRECTED_AT = new Date('2026-06-16T00:00:00Z');

describe('import/reimport-unchanged', () => {
    it.effect('writes, queues and flags nothing when every row is already stored', () =>
        Effect.gen(function* () {
            const { entries, inputs, transactions } = yield* importRows(ROW_COUNT);

            expect(yield* countWrites(importInputs(inputs))).toBe(0);
            expect(yield* fetchQueued).toEqual([]);
            expect(yield* fetchTransactions).toEqual(transactions);
            expect(yield* fetchEntries).toEqual(entries);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('still returns the stored payments of an unchanged file in file order', () =>
        Effect.gen(function* () {
            const { inputs, transactions } = yield* importRows(3);
            const result = yield* importInputs(inputs.toReversed());

            expect(result.transactions.map(({ id }) => id)).toEqual(transactions.map(({ id }) => id).toReversed());
            expect(result.refilledTransactions).toEqual([]);
            expect(result.rematchTransactions).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        ['title', { title: 'Corrected merchant' }, {}],
        ['comment', { comment: 'Bank note' }, {}],
        ['time', { operatedAt: new Date(OPERATED_AT.getTime() + 60_000) }, { operatedMinuteOfDay: 721 }]
    ] as const)('rewrites only the payment whose %s changed', ([, change, generated]) =>
        Effect.gen(function* () {
            const { inputs, transactions } = yield* importRows(3);

            yield* importInputs(inputs.map((input, index) => (index === 1 ? { ...input, ...change } : input)));

            expect(yield* fetchTransactions).toEqual(
                transactions.map((transaction, index) =>
                    index === 1 ? { ...transaction, ...change, ...generated, needsEmbedding: true } : transaction
                )
            );
            expect((yield* fetchQueued).map(({ syncId }) => syncId)).toEqual([transactions[1].syncId]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('stores a changed IBAN of one entry', () =>
        Effect.gen(function* () {
            const { inputs, transactions } = yield* importRows(1);
            const entries = inputs[0].entries.map(entry => ({ ...entry, toIban: 'UA1' }));

            yield* importInputs([{ ...inputs[0], entries }]);

            expect((yield* fetchEntries).map(({ toIban }) => toIban)).toEqual(['UA1', 'UA1']);
            expect(yield* fetchQueued).toMatchObject([{ syncId: transactions[0].syncId }]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('values an unchanged payment again after its historical rate changed', () =>
        Effect.gen(function* () {
            const foreign = yield* requireInstrument('EUR');
            const base = yield* requireInstrument('USD');
            yield* seedHistoricalRate(foreign.id, base.id, '2026-06-15', 2);
            const { inputs } = yield* importRows(1, foreign.id);

            yield* seedHistoricalRate(foreign.id, base.id, '2026-06-15', 3);
            yield* importInputs(inputs);

            expect((yield* fetchEntries).map(({ baseAmount }) => baseAmount)).toEqual([30 * PRECISION, 3 * PRECISION]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('fills in a missing fingerprint', () =>
        Effect.gen(function* () {
            const { inputs, transactions } = yield* importRows(1);
            yield* testDb.update(TransactionEntityTable).set({ importFingerprint: null });

            yield* importInputs(inputs);

            expect((yield* fetchTransactions)[0].importFingerprint).toBe(transactions[0].importFingerprint);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([1, 500])('stores only the last of two rows that update one payment with batches of %i', batchSize =>
        Effect.gen(function* () {
            const { account, entries, inputs, transactions } = yield* importRows(1);
            const [input] = inputs;
            const alias: TransactionCreateInputInterface = {
                ...changeAmount(input, 17),
                title: 'Other title',
                type: TransactionTypeEnum.INCOME,
                exchangeRate: 2,
                fromAccountId: null,
                toAccountId: account.id,
                externalId: 'alias',
                externalIdAliases: ['row-0']
            };

            yield* importInputs([alias, input], batchSize);

            const [transaction] = yield* fetchTransactions;

            expect(transaction).toEqual({ ...transactions[0], needsEmbedding: batchSize === 1 });
            expect((yield* fetchEntries).map(({ amount, externalId }) => [amount, externalId])).toEqual(
                entries.map(({ amount, externalId }) => [amount, externalId])
            );
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('gives a payment stored under a legacy id to only one of two rows that share it', () =>
        Effect.gen(function* () {
            const { inputs, transactions } = yield* importRows(1);
            const rows = ['first', 'second'].map(externalId => ({
                ...inputs[0],
                externalId,
                externalIdAliases: ['row-0'],
                entries: inputs[0].entries.map(entry => ({ ...entry, externalId: `${externalId}${entry.type}` }))
            }));

            const result = yield* importInputs(rows);
            const stored = yield* fetchTransactions;

            expect(stored.map(({ externalId }) => externalId)).toEqual(['first', 'second']);
            expect(result.transactions.map(({ id }) => id)).toEqual(stored.map(({ id }) => id));
            expect(stored[0].id).toBe(transactions[0].id);

            yield* importInputs(rows);

            expect(yield* fetchTransactions).toHaveLength(2);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('returns unchanged payments without their entries', () =>
        Effect.gen(function* () {
            const { inputs } = yield* importRows(1);
            const { transactions } = yield* importInputs(inputs);

            expect(transactions[0]).not.toHaveProperty('entries');
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps every entry when only the title, comment or time changed', () =>
        Effect.gen(function* () {
            const { entries, inputs } = yield* importRows(1);

            yield* importInputs([
                { ...inputs[0], title: 'Corrected', comment: 'Note', operatedAt: new Date(OPERATED_AT.getTime() + 60_000) }
            ]);

            expect(yield* fetchEntries).toEqual(entries);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('drops a fee that the bank no longer reports', () =>
        Effect.gen(function* () {
            const { entries, inputs } = yield* importRows(1);

            yield* importInputs([{ ...inputs[0], entries: [inputs[0].entries[0]] }]);

            expect((yield* fetchEntries).map(({ amount }) => amount)).toEqual([entries[0].amount]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the stored columns that a bank row does not carry', () =>
        Effect.gen(function* () {
            const { inputs } = yield* importRows(1);
            yield* testDb.update(TransactionEntryEntityTable).set({ sequence: 4, providerBalance: 7, quotedAmount: 9 });
            const entries = yield* fetchEntries;

            yield* importInputs([{ ...inputs[0], entries: inputs[0].entries.map(entry => ({ ...entry, toIban: 'UA1' })) }]);

            expect(yield* fetchEntries).toEqual(entries.map(entry => ({ ...entry, toIban: 'UA1' })));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps a household payment in its zone', () =>
        Effect.gen(function* () {
            const { account, inputs } = yield* importRows(1);
            const household = { syncZone: 'household' };
            yield* testDb.update(AccountEntityTable).set(household).where(eq(AccountEntityTable.id, account.id));
            yield* testDb.update(TransactionEntityTable).set(household);
            yield* testDb.update(TransactionEntryEntityTable).set(household);
            yield* testDb.delete(SyncOutboxEntityTable);
            const entries = yield* fetchEntries;

            expect(yield* countWrites(importInputs(inputs))).toBe(0);
            expect(yield* fetchQueued).toEqual([]);
            expect(yield* fetchEntries).toEqual(entries);

            yield* importInputs([changeAmount(inputs[0], 50)]);

            expect((yield* fetchEntries).map(({ amount, syncZone }) => [amount, syncZone])).toEqual([
                [50 * PRECISION, 'household'],
                [PRECISION, 'household']
            ]);

            yield* testDb.delete(TransactionEntryEntityTable);
            yield* importInputs([changeAmount(inputs[0], 50)]);

            expect((yield* fetchEntries).map(({ syncZone }) => syncZone)).toEqual(['household', 'household']);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect.each([
        ['nothing', {}],
        ['the title', { title: 'Corrected merchant' }],
        ['the IBAN', { toIban: 'UA1' }],
        ['the time', { operatedAt: CORRECTED_AT }],
        ['the amount', { amount: 50 }]
    ] as const)('keeps a debt payment linked and dated when the bank changes %s', ([, change]) =>
        Effect.gen(function* () {
            const { account, inputs, transactions } = yield* importRows(1);
            const [{ id }] = transactions;
            yield* attachToDebt(id, account.instrumentId);
            const [entry, fee] = inputs[0].entries;

            yield* importInputs([
                { ...inputs[0], ...change, entries: [{ ...entry, ...Struct.pick({ ...entry, ...change }, ['amount', 'toIban']) }, fee] }
            ]);

            const [storedEntry] = yield* fetchEntries;

            expect(yield* fetchDebtEvent(id)).toMatchObject({
                transactionEntryId: storedEntry.id,
                amount: storedEntry.amount,
                operatedAt: (yield* fetchTransactions)[0].operatedAt
            });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('changes nothing when the import fails halfway and applies everything on a retry', () =>
        Effect.gen(function* () {
            const { account, entries, inputs, transactions } = yield* importRows(3);
            yield* attachToDebt(transactions[0].id, account.instrumentId);
            yield* testDb.delete(SyncOutboxEntityTable);
            const stored = yield* fetchTransactions;
            const debtEvent = yield* fetchDebtEvent(transactions[0].id);
            const rows = [changeAmount(inputs[0], 50), { ...inputs[1], title: 'Corrected' }, inputs[2], buildInput(account.id, 3)];
            yield* testDb.run(
                sql`CREATE TRIGGER fail_new_row BEFORE INSERT ON transactions WHEN NEW.external_id = 'row-3' BEGIN SELECT RAISE(ABORT, 'failed'); END`
            );

            expect((yield* Effect.exit(importInputs(rows, 2)))._tag).toBe('Failure');
            expect(yield* fetchTransactions).toEqual(stored);
            expect((yield* fetchEntries).map(({ id, amount }) => [id, amount])).toEqual(entries.map(({ id, amount }) => [id, amount]));
            expect(yield* fetchDebtEvent(transactions[0].id)).toEqual(debtEvent);
            expect(yield* fetchQueued).toEqual([]);

            yield* testDb.run(sql`DROP TRIGGER fail_new_row`);
            yield* importInputs(rows, 2);

            expect((yield* fetchTransactions).map(({ title }) => title)).toEqual(['Merchant 0', 'Corrected', 'Merchant 2', 'Merchant 3']);
            expect((yield* fetchDebtEvent(transactions[0].id)).amount).toBe(50 * PRECISION);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('values a split payment on its corrected date and keeps the split', () =>
        Effect.gen(function* () {
            const foreign = yield* requireInstrument('EUR');
            const base = yield* requireInstrument('USD');
            yield* seedHistoricalRate(foreign.id, base.id, '2026-06-15', 2);
            yield* seedHistoricalRate(foreign.id, base.id, '2026-06-16', 3);
            const account = yield* seed.account({ externalSource: ExternalSourceEnum.ERSTE, instrumentId: foreign.id });
            const input = buildInput(account.id, 0);
            const [entry] = input.entries;
            const bankRow = { ...input, entries: [entry] };
            yield* importInputs([bankRow]);
            const [transaction] = yield* fetchTransactions;
            yield* (yield* TransactionService).updateById(transaction.id, {
                entries: [
                    { ...entry, amount: 6 },
                    { ...entry, amount: 4, externalId: null }
                ],
                tagIds: []
            });
            const split = yield* fetchEntries;

            yield* importInputs([bankRow]);
            expect(yield* fetchEntries).toEqual(split);

            yield* importInputs([{ ...bankRow, operatedAt: CORRECTED_AT }]);

            expect((yield* fetchEntries).map(({ amount, baseAmount, id }) => [id, amount, baseAmount])).toEqual(
                split.map(({ amount, id }) => [id, amount, amount * 3])
            );
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('still merges an income into its transfer when the file is imported again a day later', () =>
        Effect.gen(function* () {
            const startsAt = new Date('2027-05-20T10:00:00Z');
            const { transfer } = yield* seedTransferAccountsAt(startsAt);
            const savings = yield* seed.account({ title: 'File savings', externalSource: ExternalSourceEnum.ERSTE });
            const editedTransfer = yield* transfer('edited', 0, savings.id);
            yield* transfer('next', 3, savings.id);
            yield* testDb
                .update(TransactionEntityTable)
                .set({ updatedBy: TransactionUpdatedByEnum.USER })
                .where(eq(TransactionEntityTable.id, editedTransfer.id));
            const mccCategoryId = (yield* testQueryService.findMccByCode('4829')).id;
            const [entry] = buildInput(savings.id, 0).entries;
            const income: TransactionCreateInputInterface = {
                ...buildInput(savings.id, 0),
                type: TransactionTypeEnum.INCOME,
                operatedAt: new Date(startsAt.getTime() + 60_000),
                fromAccountId: null,
                toAccountId: savings.id,
                entries: [{ ...entry, type: TransactionEntryTypeEnum.DEBIT, mccCategoryId }]
            };

            yield* importInputs([income]);
            yield* testDb.update(TransactionEntityTable).set({ createdAt: sql`${TransactionEntityTable.createdAt} - 86400` });
            yield* testDb.update(TransactionEntryEntityTable).set({ createdAt: sql`${TransactionEntryEntityTable.createdAt} - 86400` });
            yield* importInputs([income]);
            yield* (yield* AccountBalanceIncrementalService).updateAllBalances(false);
            yield* (yield* TransferConsolidationService).consolidate(null);

            expect(yield* fetchAccountBalance(savings.id)).toBe(20 * PRECISION);
        }).pipe(Effect.provide(TestLayer))
    );
});
