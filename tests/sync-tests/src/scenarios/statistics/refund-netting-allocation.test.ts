import {
    CategoryEntityTable,
    DEFAULT_TRANSACTION_FILTER,
    LanguageEnum,
    PRECISION,
    StatisticsRepository,
    TransactionEntryEntityTable,
    TransactionEntryTypeEnum,
    UserIconNameEnum
} from '@budgie/contracts';
import { AccountBalanceIncrementalService, TransferConsolidationService } from '@budgie/ledger';
import { describe, expect, it } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { fetchExpenseEntries, seed, TestLayer, testDb } from '../../harness';
import { insertOne } from '../../harness/db/insert-one';
import { seedRefundedExpense } from '../../harness/seed/seed-refund-fixture';

const CENT = PRECISION / 100;
const SEPTEMBER = { from: new Date(2026, 8, 1), to: new Date(2026, 8, 30, 23, 59, 59) };
const OCTOBER = { from: new Date(2026, 9, 1), to: new Date(2026, 9, 31, 23, 59, 59) };
const REFUND_DELAY_SECONDS = 20 * 86_400;

const insertCategory = (title: string) =>
    insertOne(CategoryEntityTable, { title, titleSearch: title.toLowerCase(), icon: UserIconNameEnum.House, parentId: null });

const seedSplitRefundedPurchase = Effect.fnUntraced(function* (splitAmounts: readonly [number, number], refundAmount: number) {
    const transferConsolidationService = yield* TransferConsolidationService;
    const account = yield* seed.account({ externalId: `split-refund-${splitAmounts.join('-')}` });
    const first = yield* insertCategory(`Split first ${splitAmounts[0]}`);
    const second = yield* insertCategory(`Split second ${splitAmounts[1]}`);
    const { expense } = yield* seedRefundedExpense({
        accountId: account.id,
        expenseAmount: splitAmounts[0] + splitAmounts[1],
        refundAmounts: [refundAmount],
        expenseOperatedAt: new Date(2026, 8, 15, 12),
        refundDelaySeconds: REFUND_DELAY_SECONDS,
        externalIdPrefix: `split-${splitAmounts.join('-')}`
    });

    yield* transferConsolidationService.consolidate(null);

    const [credit] = (yield* fetchExpenseEntries(expense.id)).filter(entry => entry.type === TransactionEntryTypeEnum.CREDIT);

    yield* testDb
        .update(TransactionEntryEntityTable)
        .set({ amount: splitAmounts[0], baseAmount: splitAmounts[0], categoryId: first.id })
        .where(eq(TransactionEntryEntityTable.id, credit.id));
    yield* insertOne(TransactionEntryEntityTable, {
        transactionId: expense.id,
        accountId: account.id,
        type: TransactionEntryTypeEnum.CREDIT,
        amount: splitAmounts[1],
        externalId: null,
        exchangeRate: 1,
        baseInstrumentId: credit.baseInstrumentId,
        baseExchangeRate: 1,
        baseAmount: splitAmounts[1],
        toIban: null,
        categoryId: second.id,
        mccCategoryId: null,
        originalTransactionId: null
    });

    return { account, first, second };
});

describe('statistics refund netting allocation', () => {
    it.effect('allocates a refund across split entries in cents so the netted total never exceeds what was spent', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const { account, first, second } = yield* seedSplitRefundedPurchase([CENT, CENT], CENT);
            const filters = { ...DEFAULT_TRANSACTION_FILTER, date: SEPTEMBER };
            const [totals] = yield* statisticsRepository.getTotalIncomeAndExpenseQuery(filters, account.instrumentId);
            const ranking = yield* statisticsRepository.getExpenseByCategoryQuery(filters, account.instrumentId, LanguageEnum.EN);
            const amountOf = (categoryId: number) => ranking.find(row => row.category?.id === categoryId)?.amount ?? 0;

            expect(totals.expense).toBe(CENT);
            expect(amountOf(first.id) + amountOf(second.id)).toBe(CENT);
            expect(ranking.reduce((sum, row) => sum + row.amount, 0)).toBe(totals.expense);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('marks a missing valuation on a refund leg even when the purchase itself is valued', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const { account } = yield* seedSplitRefundedPurchase([60 * PRECISION, 40 * PRECISION], 60 * PRECISION);
            const filters = { ...DEFAULT_TRANSACTION_FILTER, date: SEPTEMBER };
            const [complete] = yield* statisticsRepository.getFinanceTotalsQuery(filters, account.instrumentId);
            const [purchase] = yield* statisticsRepository.getLargestPurchaseQuery(filters, account.instrumentId);

            expect(purchase).toMatchObject({ amount: 40 * PRECISION, isValued: true });
            expect(complete).toMatchObject({ expense: 40 * PRECISION, expenseComplete: true, incomeComplete: true });

            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ baseInstrumentId: account.instrumentId, baseAmount: null })
                .where(eq(TransactionEntryEntityTable.type, TransactionEntryTypeEnum.DEBIT));

            const [incomplete] = yield* statisticsRepository.getFinanceTotalsQuery(filters, account.instrumentId);
            const [unvaluedPurchase] = yield* statisticsRepository.getLargestPurchaseQuery(filters, account.instrumentId);

            expect(unvaluedPurchase.isValued).toBe(false);
            expect(incomplete).toMatchObject({ expenseComplete: false, incomeComplete: true });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('uses the same refund cutoff for totals, category allocation and largest purchase', () =>
        Effect.gen(function* () {
            const repository = yield* StatisticsRepository;
            const { account, first } = yield* seedSplitRefundedPurchase([60 * PRECISION, 40 * PRECISION], 60 * PRECISION);
            const filters = { ...DEFAULT_TRANSACTION_FILTER, date: SEPTEMBER };
            const totals = (asOf?: Date) => repository.getFinanceTotalsQuery(filters, account.instrumentId, asOf);
            const categories = (asOf: Date) => repository.getExpenseByCategoryQuery(filters, account.instrumentId, LanguageEnum.EN, asOf);
            const largest = (asOf: Date) => repository.getLargestPurchaseQuery(filters, account.instrumentId, asOf);
            const [before] = yield* totals(SEPTEMBER.to);
            const [after] = yield* totals(OCTOBER.to);

            expect(before).toMatchObject({ expense: 100 * PRECISION, expenseComplete: true, hasActivity: true });
            expect(after).toEqual((yield* totals())[0]);
            expect(after.expense).toBe(40 * PRECISION);
            expect((yield* categories(SEPTEMBER.to)).find(row => row.category?.id === first.id)?.amount).toBe(60 * PRECISION);
            expect((yield* categories(OCTOBER.to)).find(row => row.category?.id === first.id)?.amount).toBe(24 * PRECISION);
            expect((yield* largest(SEPTEMBER.to))[0]).toMatchObject({ amount: before.expense, isValued: true });
            expect((yield* largest(OCTOBER.to))[0]).toMatchObject({ amount: after.expense, isValued: true });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('ignores a future foreign refund estimate until its posting day, then rejects the unconfirmed leg', () =>
        Effect.gen(function* () {
            const repository = yield* StatisticsRepository;
            const { account } = yield* seedSplitRefundedPurchase([60 * PRECISION, 40 * PRECISION], 60 * PRECISION);
            const instrument = yield* seed.instrument({ code: 'XTS', name: 'Test currency', symbol: 'X' });
            const wallet = yield* seed.account({ instrumentId: instrument.id });
            const filters = { ...DEFAULT_TRANSACTION_FILTER, date: SEPTEMBER };

            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ accountId: wallet.id, baseInstrumentId: account.instrumentId, baseExchangeRate: null })
                .where(eq(TransactionEntryEntityTable.type, TransactionEntryTypeEnum.DEBIT));
            yield* (yield* AccountBalanceIncrementalService).updateAllBalances(false);

            const [before] = yield* repository.getFinanceTotalsQuery(filters, account.instrumentId, SEPTEMBER.to);
            const [after] = yield* repository.getFinanceTotalsQuery(filters, account.instrumentId, OCTOBER.to);
            const [legacy] = yield* repository.getFinanceTotalsQuery(filters, account.instrumentId);
            const [purchase] = yield* repository.getLargestPurchaseQuery(filters, account.instrumentId, OCTOBER.to);

            expect(before).toMatchObject({ expense: 100 * PRECISION, expenseComplete: true });
            expect(after.expenseComplete).toBe(false);
            expect(purchase.isValued).toBe(false);
            expect(legacy).toMatchObject({ expense: 40 * PRECISION, expenseComplete: true });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('preserves activity when a posted refund fully offsets a purchase', () =>
        Effect.gen(function* () {
            const repository = yield* StatisticsRepository;
            const { account } = yield* seedSplitRefundedPurchase([60 * PRECISION, 40 * PRECISION], 100 * PRECISION);
            const [totals] = yield* repository.getFinanceTotalsQuery(
                { ...DEFAULT_TRANSACTION_FILTER, date: SEPTEMBER },
                account.instrumentId,
                OCTOBER.to
            );

            expect(totals).toMatchObject({ expense: 0, income: 0, hasActivity: true, expenseComplete: true });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('distinguishes credits and refunds rounded to zero from an unallocatable posted refund', () =>
        Effect.gen(function* () {
            const repository = yield* StatisticsRepository;

            yield* seedSplitRefundedPurchase([60 * PRECISION, 40 * PRECISION], 60 * PRECISION);

            const instrument = yield* seed.instrument({ code: 'XTS', name: 'Test currency', symbol: 'X' });
            const totals = (asOf: Date) =>
                repository.getFinanceTotalsQuery({ ...DEFAULT_TRANSACTION_FILTER, date: SEPTEMBER }, instrument.id, asOf);

            yield* testDb.update(TransactionEntryEntityTable).set({
                amount: PRECISION / 10,
                baseInstrumentId: instrument.id,
                baseExchangeRate: 0.02,
                baseAmount: PRECISION / 500
            });
            yield* (yield* AccountBalanceIncrementalService).updateAllBalances(false);

            expect((yield* totals(OCTOBER.to))[0]).toMatchObject({ expense: 0, expenseComplete: true, hasActivity: true });

            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ amount: PRECISION / 2, baseAmount: CENT })
                .where(eq(TransactionEntryEntityTable.type, TransactionEntryTypeEnum.DEBIT));
            yield* (yield* AccountBalanceIncrementalService).updateAllBalances(false);

            expect((yield* totals(SEPTEMBER.to))[0]).toMatchObject({ expense: 0, expenseComplete: true, hasActivity: true });
            expect((yield* totals(OCTOBER.to))[0].expenseComplete).toBe(false);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('reports only the selected category share of a refund netted against a split purchase', () =>
        Effect.gen(function* () {
            const statisticsRepository = yield* StatisticsRepository;
            const { account, first, second } = yield* seedSplitRefundedPurchase([60 * PRECISION, 40 * PRECISION], 60 * PRECISION);
            const captionOf = (categoryId: number, date: typeof OCTOBER) =>
                Effect.map(
                    statisticsRepository.getNettedRefundsQuery(
                        { ...DEFAULT_TRANSACTION_FILTER, categoryIds: [categoryId], date },
                        account.instrumentId
                    ),
                    ([row]) => row.amount
                );
            const ranking = yield* statisticsRepository.getExpenseByCategoryQuery(
                { ...DEFAULT_TRANSACTION_FILTER, date: SEPTEMBER },
                account.instrumentId,
                LanguageEnum.EN
            );
            const netOf = (categoryId: number) => ranking.find(row => row.category?.id === categoryId)?.amount;

            expect([netOf(first.id), netOf(second.id)]).toStrictEqual([24 * PRECISION, 16 * PRECISION]);
            expect(yield* captionOf(first.id, OCTOBER)).toBe(36 * PRECISION);
            expect(yield* captionOf(second.id, OCTOBER)).toBe(24 * PRECISION);
            expect(yield* captionOf(first.id, SEPTEMBER)).toBe(60 * PRECISION - 24 * PRECISION);
        }).pipe(Effect.provide(TestLayer))
    );
});
