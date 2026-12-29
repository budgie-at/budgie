import {
    AccountTypeEnum,
    ExternalSourceEnum,
    TransactionConsolidationTypeEnum,
    TransactionDayNetAmountRepository,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    convertToMicroUnits
} from '@budgie/contracts';
import { AccountBalanceIncrementalService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { explainQueryPlan, insertOne, seed, TestLayer } from '../../harness';

const DAY = new Date(2026, 2, 10, 12, 0, 0);
const BEFORE = new Date(2026, 2, 9, 12, 0, 0);
const AFTER = new Date(2026, 2, 11, 12, 0, 0);
const FROM = new Date(2026, 2, 10, 0, 0, 0);
const TO = new Date(2026, 2, 10, 23, 59, 59, 999);
const LATER = new Date(2026, 2, 20, 12, 0, 0);

const insertTransaction = (values: Partial<typeof TransactionEntityTable.$inferInsert>) =>
    insertOne(TransactionEntityTable, {
        type: TransactionTypeEnum.EXPENSE,
        title: 'Store',
        externalSource: ExternalSourceEnum.MONOBANK,
        operatedAt: DAY,
        exchangeRate: 1,
        fromAccountId: null,
        toAccountId: null,
        comment: '',
        updatedBy: null,
        ...values
    });

const insertEntry = (
    transactionId: number,
    accountId: number,
    units: number,
    values: Partial<typeof TransactionEntryEntityTable.$inferInsert> = {}
) =>
    insertOne(TransactionEntryEntityTable, {
        transactionId,
        accountId,
        type: TransactionEntryTypeEnum.CREDIT,
        amount: convertToMicroUnits(units),
        exchangeRate: 1,
        baseInstrumentId: 1,
        baseExchangeRate: 1,
        baseAmount: convertToMicroUnits(units),
        toIban: null,
        categoryId: null,
        mccCategoryId: null,
        originalTransactionId: null,
        ...values
    });

const seedEveryExclusion = Effect.fnUntraced(function* (unrelatedCount: number) {
    const account = yield* seed.account({ type: AccountTypeEnum.CASH, title: 'Measured' });
    const other = yield* seed.account({ type: AccountTypeEnum.CASH, title: 'Other' });
    const expense = Effect.fnUntraced(function* (units: number, values: Partial<typeof TransactionEntityTable.$inferInsert> = {}) {
        const transaction = yield* insertTransaction(values);
        yield* insertEntry(transaction.id, account.id, units);

        return transaction;
    });
    const parent = yield* expense(1, { operatedAt: BEFORE });

    yield* expense(2);
    yield* expense(4, { operatedAt: AFTER });
    yield* expense(8, { deletedAt: DAY });
    yield* expense(16, { consolidationParentTransactionId: parent.id });

    const split = yield* expense(32);
    yield* insertEntry(split.id, account.id, 64, { deletedAt: DAY });
    yield* insertEntry(split.id, account.id, 128, { originalTransactionId: parent.id });
    yield* insertEntry(split.id, other.id, 256);

    const refund = Effect.fnUntraced(function* (
        units: number,
        source: Partial<typeof TransactionEntityTable.$inferInsert> = {},
        canonical: Partial<typeof TransactionEntityTable.$inferInsert> = {},
        entry: Partial<typeof TransactionEntryEntityTable.$inferInsert> = {}
    ) {
        const target = yield* insertTransaction({
            operatedAt: BEFORE,
            consolidationType: TransactionConsolidationTypeEnum.REFUND,
            ...canonical
        });
        const original = yield* insertTransaction({
            type: TransactionTypeEnum.INCOME,
            consolidationParentTransactionId: target.id,
            ...source
        });
        yield* insertEntry(target.id, account.id, units, {
            type: TransactionEntryTypeEnum.DEBIT,
            originalTransactionId: original.id,
            ...entry
        });
    });

    yield* refund(512);
    yield* refund(1024, { deletedAt: DAY });
    yield* refund(2048, { operatedAt: BEFORE });
    yield* refund(4096, { operatedAt: AFTER });
    yield* refund(8192, {}, {}, { deletedAt: DAY });
    yield* refund(16_384, {}, { deletedAt: DAY });
    yield* refund(32_768, {}, { consolidationParentTransactionId: parent.id });
    yield* refund(65_536, {}, { consolidationType: null });
    yield* refund(131_072, {}, {}, { accountId: other.id });

    yield* Effect.forEach(Array.from({ length: unrelatedCount }), () => insertTransaction({}));

    const accountBalanceIncrementalService = yield* AccountBalanceIncrementalService;
    yield* accountBalanceIncrementalService.updateBalancesByAccountIds([account.id, other.id]);

    return { account, other };
});

const getDayNetAmounts = (accountIds: number[] | null) =>
    Effect.flatMap(TransactionDayNetAmountRepository, transactionDayNetAmountRepository =>
        transactionDayNetAmountRepository.getDayNetAmounts(accountIds, FROM, TO, 1)
    );

const RANGE_SEARCH = 'USING INDEX transactions_operated_at_idx (operated_at>? AND operated_at<?)';
const REFUND_SEARCH = 'SEARCH transaction_entries USING INDEX transaction_entries_original_transaction_idx (original_transaction_id=?)';
const ENTRY_COUNT = 'SEARCH transaction_entries USING COVERING INDEX transaction_entries_account_idx (account_id=?)';

const isAccountSearch = (step: string) => step.startsWith('SEARCH transaction_entries') && step.includes('(account_id=?');

describe('transaction/day-net-amounts filters', () => {
    it.effect.each([0, 100])('counts only what belongs to the filtered day with %i unrelated transactions', unrelatedCount =>
        Effect.gen(function* () {
            const { account, other } = yield* seedEveryExclusion(unrelatedCount);

            const [filtered] = yield* getDayNetAmounts([account.id]);
            const [global] = yield* getDayNetAmounts(null);

            expect(filtered).toMatchObject({ day: '2026-03-10', amount: convertToMicroUnits(512 - 2 - 32), unvaluedCount: 0 });
            expect(filtered.baseAmount).toBe(filtered.amount);
            expect(global.amount).toBe(convertToMicroUnits(512 + 131_072 - 2 - 32 - 256));
            expect(other.id).not.toBe(account.id);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('keeps an overlapping day identical when a wider range switches to driving from the account', () =>
        Effect.gen(function* () {
            const { account } = yield* seedEveryExclusion(0);
            const repository = yield* TransactionDayNetAmountRepository;
            yield* Effect.forEach(Array.from({ length: 100 }), () => insertTransaction({ operatedAt: LATER }));
            const read = (to: Date) =>
                repository
                    .getDayNetAmounts([account.id], FROM, to, 1)
                    .pipe(Effect.provideService(TransactionDayNetAmountRepository, repository));

            expect(yield* explainQueryPlan(read(TO))).toContain(`SEARCH original_transaction ${RANGE_SEARCH}`);
            expect(yield* explainQueryPlan(read(LATER))).not.toContain(`SEARCH original_transaction ${RANGE_SEARCH}`);
            expect((yield* read(LATER)).filter(row => row.day === '2026-03-10')).toEqual(yield* read(TO));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('drives from the date range when the account is large for the range', () =>
        Effect.gen(function* () {
            const { account } = yield* seedEveryExclusion(0);
            const repository = yield* TransactionDayNetAmountRepository;
            const olderExpense = yield* insertTransaction({ operatedAt: BEFORE });
            yield* Effect.forEach(Array.from({ length: 40 }), () => insertEntry(olderExpense.id, account.id, 1, { deletedAt: DAY }));

            for (const accountIds of [null, [account.id]]) {
                const plan = yield* explainQueryPlan(
                    getDayNetAmounts(accountIds).pipe(Effect.provideService(TransactionDayNetAmountRepository, repository))
                );

                expect(plan.filter(step => step === `SEARCH transactions ${RANGE_SEARCH}`)).toHaveLength(accountIds === null ? 1 : 2);
                expect(plan).toContain(`SEARCH original_transaction ${RANGE_SEARCH}`);
                expect(plan).toContain(REFUND_SEARCH);
                expect(plan.filter(step => isAccountSearch(step) && step !== ENTRY_COUNT)).toEqual([]);
                expect(plan.filter(step => step.startsWith('SCAN transaction'))).toEqual([]);
            }
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('drives from the account when the account is small for the range', () =>
        Effect.gen(function* () {
            const { account } = yield* seedEveryExclusion(100);
            const repository = yield* TransactionDayNetAmountRepository;
            const plan = yield* explainQueryPlan(
                getDayNetAmounts([account.id]).pipe(Effect.provideService(TransactionDayNetAmountRepository, repository))
            );

            expect(plan).toContain('SEARCH original_transaction USING INDEX transactions_active_idx (id=? AND rowid=?)');
            expect(plan).not.toContain(`SEARCH original_transaction ${RANGE_SEARCH}`);
            expect(plan.filter(step => isAccountSearch(step) && step !== ENTRY_COUNT)).toHaveLength(2);
            expect(plan.filter(step => step === `SEARCH transactions ${RANGE_SEARCH}`)).toHaveLength(1);
            expect(plan.filter(step => step.startsWith('SCAN transaction'))).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );
});
