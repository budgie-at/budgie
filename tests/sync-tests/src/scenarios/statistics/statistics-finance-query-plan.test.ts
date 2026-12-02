import { AccountTypeEnum, LanguageEnum, StatisticsRepository } from '@budgie/contracts';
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
const LEDGER_SCAN_PATTERN = /^SCAN (?:TABLE )?(?:transactions|transaction_entries|refund_entry|ledger_credit)(?:\s|$)/u;

const QUERY_BUILDERS: Record<string, (statisticsRepository: StatisticsRepositoryShape) => Effect.Effect<unknown, unknown, Db>> = {
    'expense category breakdown (control)': repository =>
        repository.getExpenseByCategoryQuery(JUNE_FILTERS, DEFAULT_INSTRUMENT_ID, LanguageEnum.EN),
    'income category breakdown (control)': repository =>
        repository.getIncomeByCategoryQuery(JUNE_FILTERS, DEFAULT_INSTRUMENT_ID, LanguageEnum.EN),
    'expense merchant breakdown': repository => repository.getExpenseByMerchantQuery(JUNE_FILTERS, DEFAULT_INSTRUMENT_ID),
    'income merchant breakdown': repository => repository.getIncomeByMerchantQuery(JUNE_FILTERS, DEFAULT_INSTRUMENT_ID),
    'expense account breakdown': repository => repository.getExpenseByAccountQuery(JUNE_FILTERS, DEFAULT_INSTRUMENT_ID),
    'income account breakdown': repository => repository.getIncomeByAccountQuery(JUNE_FILTERS, DEFAULT_INSTRUMENT_ID),
    'title search': repository => repository.findTransactionsByTitleQuery(buildTitleSearchQuery('silpo'))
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
});

describe('finance query plans', () => {
    Object.entries(QUERY_BUILDERS).forEach(([name, buildQuery]) => {
        it.effect(`${name} reads transactions through the date index and never scans the ledger`, () =>
            Effect.gen(function* () {
                const statisticsRepository = yield* StatisticsRepository;

                yield* seedRepresentativeLedger();

                const plan = yield* explainQueryPlan(buildQuery(statisticsRepository));

                expect(plan.some(detail => DATE_INDEX_PATTERN.test(detail))).toBe(true);
                expect(plan.filter(detail => LEDGER_SCAN_PATTERN.test(detail))).toEqual([]);
            }).pipe(Effect.provide(TestLayer))
        );
    });
});
