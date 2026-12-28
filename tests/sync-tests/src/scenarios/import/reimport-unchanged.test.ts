import { DatabaseSync } from 'node:sqlite';

import {
    AccountDebtTypeEnum,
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
    TransferConsolidationService
} from '@budgie/ledger';
import { describe, expect, it, vi } from '@effect/vitest';
import { asc, eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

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

const importInputs = Effect.fnUntraced(function* (inputs: TransactionCreateInputInterface[]) {
    const importService = yield* TransactionImportService;
    const known = (yield* fetchTransactions).map(({ externalId, id }): [string, number] => [externalId ?? '', id]);

    return yield* importService.bulkUpsertPreparedImported(importService.prepareImportedInputs(inputs, new Map(known)));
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

    it.effect('keeps the last row when two rows of a file update one payment and the last one is unchanged', () =>
        Effect.gen(function* () {
            const { entries, inputs, transactions } = yield* importRows(1);
            const [input] = inputs;
            const alias = { ...input, title: 'Other title', externalId: 'alias', externalIdAliases: ['row-0'] };

            yield* importInputs([alias, input]);

            const [transaction] = yield* fetchTransactions;

            expect(transaction).toEqual({ ...transactions[0], needsEmbedding: true });
            expect((yield* fetchEntries).map(({ amount, externalId }) => [amount, externalId])).toEqual(
                entries.map(({ amount, externalId }) => [amount, externalId])
            );
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps the entry link of a debt payment', () =>
        Effect.gen(function* () {
            const { account, entries, inputs, transactions } = yield* importRows(1);
            const debtAccount = yield* seed.account({
                type: AccountTypeEnum.DEBT,
                debtType: AccountDebtTypeEnum.BORROW,
                instrumentId: account.instrumentId
            });
            const settlementService = yield* TransactionDebtSettlementService;
            yield* settlementService.attach({ transactionId: transactions[0].id, debtAccountId: debtAccount.id });

            yield* importInputs(inputs);

            const [debtEvent] = yield* testDb
                .select()
                .from(DebtEventEntityTable)
                .where(eq(DebtEventEntityTable.transactionId, transactions[0].id));

            expect(debtEvent.transactionEntryId).toBe(entries[0].id);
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
