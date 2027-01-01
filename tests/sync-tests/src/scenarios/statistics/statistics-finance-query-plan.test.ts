import {
    AccountTypeEnum,
    LanguageEnum,
    SpendingKindEnum,
    StatisticsDrillDownKindEnum,
    StatisticsRepository,
    TransactionTypeEnum
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import {
    buildTitleSearchQuery,
    DEFAULT_INSTRUMENT_ID,
    earn,
    explainQueryPlan,
    JUNE_FILTERS,
    seed,
    spend,
    testDb,
    TestLayer
} from '../../harness';

import type { Db } from '../../harness';

type StatisticsRepositoryShape = typeof StatisticsRepository.Service;

const LEDGER_ROWS = 120;
const MERCHANTS = ['Silpo', 'ATB', 'Metro', 'Nova Poshta', 'Rozetka', 'Netflix', 'Albert Heijn'];
const DATE_INDEX_PATTERN = /USING (?:COVERING )?INDEX transactions_\w*operated\w*/u;
const LEDGER_SCAN_PATTERN = /^SCAN (?:TABLE )?(?:transactions|transaction_entries|refund_entry|ledger_credit|related)(?:\s|$)/u;

const QUERY_BUILDERS: Record<
    string,
    (statisticsRepository: StatisticsRepositoryShape, categoryId: number) => Effect.Effect<unknown, unknown, Db>
> = {
    'expense category breakdown (control)': repository =>
        repository.getExpenseByCategoryQuery(JUNE_FILTERS, DEFAULT_INSTRUMENT_ID, LanguageEnum.EN),
    'income category breakdown (control)': repository =>
        repository.getIncomeByCategoryQuery(JUNE_FILTERS, DEFAULT_INSTRUMENT_ID, LanguageEnum.EN),
    'expense merchant breakdown': repository =>
        repository.getFinanceMerchantsQuery(SpendingKindEnum.EXPENSE, JUNE_FILTERS, DEFAULT_INSTRUMENT_ID),
    'income merchant breakdown': repository =>
        repository.getFinanceMerchantsQuery(SpendingKindEnum.INCOME, JUNE_FILTERS, DEFAULT_INSTRUMENT_ID),
    'expense account breakdown': repository => repository.getExpenseByAccountQuery(JUNE_FILTERS, DEFAULT_INSTRUMENT_ID),
    'income account breakdown': repository => repository.getIncomeByAccountQuery(JUNE_FILTERS, DEFAULT_INSTRUMENT_ID),
    'largest purchase': repository => repository.getLargestPurchaseQuery(JUNE_FILTERS, DEFAULT_INSTRUMENT_ID),
    'title search': repository => repository.findTransactionsByTitleQuery(buildTitleSearchQuery('silpo')),
    'drill-down category summary': (repository, categoryId) =>
        repository.getDrillDownSummaryQuery({
            kind: StatisticsDrillDownKindEnum.CATEGORY,
            entityId: categoryId,
            type: TransactionTypeEnum.EXPENSE,
            filters: JUNE_FILTERS,
            defaultInstrumentId: DEFAULT_INSTRUMENT_ID
        }),
    'drill-down category trend': (repository, categoryId) =>
        repository.getDrillDownTrendQuery({
            kind: StatisticsDrillDownKindEnum.CATEGORY,
            entityId: categoryId,
            type: TransactionTypeEnum.EXPENSE,
            filters: JUNE_FILTERS,
            defaultInstrumentId: DEFAULT_INSTRUMENT_ID,
            buckets: [
                { from: new Date(2026, 4, 1), to: new Date(2026, 4, 31, 23, 59, 59) },
                { from: new Date(2026, 5, 1), to: new Date(2026, 5, 30, 23, 59, 59) }
            ]
        })
};

const seedRepresentativeLedger = Effect.fnUntraced(function* () {
    const card = yield* seed.account({ title: 'Card' });
    const cash = yield* seed.account({ title: 'Cash', type: AccountTypeEnum.CASH });
    const food = yield* seed.category('Food');

    yield* Effect.forEach(
        Array.from({ length: LEDGER_ROWS }, (_, index) => index),
        index => {
            const operatedAt = new Date(2026, index % 12, 1 + (index % 28), 12);
            const accountId = index % 2 === 0 ? card.id : cash.id;

            return index % 5 === 0
                ? earn(accountId, 100 + index, 'ACME SALARY', operatedAt)
                : spend(accountId, 10 + index, MERCHANTS[index % MERCHANTS.length], operatedAt, { categoryId: food.id });
        },
        { discard: true }
    );
    yield* testDb.run(sql`ANALYZE`);

    return food.id;
});

describe('finance query plans', () => {
    Object.entries(QUERY_BUILDERS).forEach(([name, buildQuery]) => {
        it.effect(`${name} reads transactions through the date index and never scans the ledger`, () =>
            Effect.gen(function* () {
                const statisticsRepository = yield* StatisticsRepository;
                const categoryId = yield* seedRepresentativeLedger();
                const plan = yield* explainQueryPlan(buildQuery(statisticsRepository, categoryId));

                expect(plan.some(detail => DATE_INDEX_PATTERN.test(detail))).toBe(true);
                expect(plan.filter(detail => LEDGER_SCAN_PATTERN.test(detail))).toEqual([]);
            }).pipe(Effect.provide(TestLayer))
        );
    });
});
