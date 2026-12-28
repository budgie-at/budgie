import { makeTestDatabase, TestSeedService } from '@budgie-at/test-kit';
import { BudgetPeriodCloseService, BudgetPeriodSnapshotRepository, BudgetRepository, computeSpent } from '@budgie/budget';
import {
    AccountEntityTable,
    Db,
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
    createTestBudget,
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
    it.effect('reconstructs the first period without optional SQLite math functions and reuses the snapshot', () =>
        Effect.gen(function* () {
            const service = yield* BudgetPeriodCloseService;
            const snapshots = yield* BudgetPeriodSnapshotRepository;
            const statements: string[] = [];
            const database = yield* makeTestDatabase(testDb.$client, statement => statements.push(statement));
            const close = service.closeDuePeriods(new Date(2026, 6, 15)).pipe(Effect.provideService(Db, database));
            const account = yield* testSeedService.account({ instrumentId: BASE_INSTRUMENT_ID });

            yield* seedParityExpense('first-close', account.id, 12);
            yield* close;
            expect(statements.join(' ')).not.toMatch(/transaction_entries/iu);

            const budget = yield* createTestBudget();

            yield* close;
            const saved = yield* snapshots.findRecent(budget.id, 2);

            expect(saved).toMatchObject([{ isReconstructed: true, overallSpent: 12 * PRECISION }]);
            expect(statements.join(' ')).toMatch(/transaction_entries/iu);
            expect(statements.join(' ')).not.toMatch(/\b(?:floor|ceil|ceiling|trunc)\s*\(/iu);

            statements.length = 0;
            yield* close;
            expect(statements.join(' ')).not.toMatch(/transaction_entries/iu);
            expect(yield* snapshots.findRecent(budget.id, 2)).toEqual(saved);
        })
    );

    it.effect('rounds signed FX amounts on both sides of half-unit ties before summing', () =>
        Effect.gen(function* () {
            const repository = yield* BudgetRepository;
            const account = yield* testSeedService.account({ instrumentId: 2 });
            const rate = 1.25;

            yield* testDb.insert(ExchangeRateEntityTable).values({
                baseInstrumentId: account.instrumentId,
                quoteInstrumentId: BASE_INSTRUMENT_ID,
                rate,
                source: 'test'
            });
            const expected = yield* Effect.forEach([[1], [2, 2], [3], [4], [-1], [-2, -2], [-3], [-4]], amounts =>
                Effect.gen(function* () {
                    const category = yield* testSeedService.category(`FX ${amounts.join(', ')}`);

                    for (const amount of amounts) {
                        yield* testSeedService.manualExpense({
                            accountId: account.id,
                            amount,
                            categoryId: category.id,
                            operatedAt: new Date(2026, 5, 15)
                        });
                    }

                    return { categoryId: category.id, spent: amounts.reduce((sum, amount) => sum + Math.round(amount * rate), 0) };
                })
            );
            const spent = yield* repository.findBudgetSpentByCategory(PERIOD_START, NEXT_PERIOD_START, BASE_INSTRUMENT_ID);

            expect(spent.spentByCategory).toEqual(expect.arrayContaining(expected));
            expect(spent.spentOverall).toBe(2);
        })
    );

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
