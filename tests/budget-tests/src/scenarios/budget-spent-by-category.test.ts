import { TestSeedService } from '@budgie-at/test-kit';
import { BudgetRepository, computeSpent } from '@budgie/budget';
import {
    AccountEntityTable,
    ExchangeRateEntityTable,
    HOUSEHOLD_SYNC_ZONE,
    InstrumentTypeEnum,
    PERSONAL_SYNC_ZONE,
    PRECISION
} from '@budgie/contracts';
import { expect, layer } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import {
    markConsolidatedChild,
    seedParityAccounts,
    seedParityExpense,
    seedParityIncome,
    seedParityTransfer,
    testDb,
    testSeedService,
    TestLayer
} from '../harness';

const PERIOD_START = new Date('2026-06-01T00:00:00.000Z');
const NEXT_PERIOD_START = new Date('2026-07-01T00:00:00.000Z');
const BASE_INSTRUMENT_ID = 1;

layer(TestLayer)('budget spent by category SQL aggregation parity', it => {
    it.effect('matches computeSpent(findBudgetSpentEntries) across FX, missing rates, uncategorized, fees, and sync zones', () =>
        Effect.gen(function* () {
            const budgetRepository = yield* BudgetRepository;
            const { bankAccount, counterpartAccount, debtAccount } = yield* seedParityAccounts();
            const food = yield* testSeedService.category('Food');
            const transport = yield* testSeedService.category('Transport');
            const euro = yield* testSeedService.instrument({
                code: 'EUR_PARITY',
                name: 'Euro parity',
                symbol: '€',
                type: InstrumentTypeEnum.FIAT
            });
            const unrated = yield* testSeedService.instrument({
                code: 'UNRATED_PARITY',
                name: 'Unrated parity',
                symbol: 'U',
                type: InstrumentTypeEnum.FIAT
            });
            const euroAccount = yield* testSeedService.account({ title: 'Euro card', instrumentId: euro.id });
            const unratedAccount = yield* testSeedService.account({ title: 'Unrated card', instrumentId: unrated.id });

            yield* testDb.insert(ExchangeRateEntityTable).values({
                baseInstrumentId: euro.id,
                quoteInstrumentId: BASE_INSTRUMENT_ID,
                rate: 1.25,
                source: 'test'
            });

            yield* testDb
                .update(AccountEntityTable)
                .set({ syncZone: HOUSEHOLD_SYNC_ZONE })
                .where(eq(AccountEntityTable.id, counterpartAccount.id));

            yield* seedParityExpense('food-1', bankAccount.id, 12);
            const feeTx = yield* seedParityExpense('food-2', counterpartAccount.id, 8);
            yield* testSeedService.feeEntry(feeTx.id, 'fee-1', { accountId: counterpartAccount.id, amount: 2 * PRECISION });
            yield* seedParityTransfer(bankAccount.id, counterpartAccount.id, 50);
            const consolidated = yield* seedParityExpense('consolidated', bankAccount.id, 25);
            yield* markConsolidatedChild(consolidated.id, feeTx.id);
            yield* seedParityExpense('debt-excluded', debtAccount.id, 40);
            yield* seedParityIncome('income-excluded', bankAccount.id, 500);

            yield* new TestSeedService(testDb).manualExpense({
                accountId: euroAccount.id,
                amount: 10 * PRECISION,
                operatedAt: new Date('2026-06-15T12:00:00.000Z'),
                title: 'Euro meal',
                categoryId: food.id
            });
            yield* new TestSeedService(testDb).manualExpense({
                accountId: unratedAccount.id,
                amount: 7 * PRECISION,
                operatedAt: new Date('2026-06-16T12:00:00.000Z'),
                title: 'Local ride',
                categoryId: transport.id
            });
            yield* new TestSeedService(testDb).manualExpense({
                accountId: bankAccount.id,
                amount: 5 * PRECISION,
                operatedAt: new Date('2026-06-17T12:00:00.000Z'),
                title: 'More food',
                categoryId: food.id
            });

            for (const syncZone of [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE]) {
                const [entries, aggregated] = yield* Effect.all([
                    budgetRepository.findBudgetSpentEntries(PERIOD_START, NEXT_PERIOD_START, BASE_INSTRUMENT_ID, syncZone),
                    budgetRepository.findBudgetSpentByCategory(PERIOD_START, NEXT_PERIOD_START, BASE_INSTRUMENT_ID, syncZone)
                ]);
                const expected = computeSpent(entries, BASE_INSTRUMENT_ID);

                expect(aggregated.spentOverall).toBe(expected.spentOverall);
                expect([...aggregated.spentByCategory].sort((left, right) => left.categoryId - right.categoryId)).toEqual(
                    [...expected.spentByCategory].sort((left, right) => left.categoryId - right.categoryId)
                );
            }
        })
    );
});
