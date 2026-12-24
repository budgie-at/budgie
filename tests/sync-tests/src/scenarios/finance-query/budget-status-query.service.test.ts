import { BudgetStatusQueryService } from '@app/finance-query/service/budget-status-query.service';
import { BudgetKindEnum, HOUSEHOLD_SYNC_ZONE, convertToMicroUnits } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    createFinanceBudget,
    FINANCE_NOW,
    freezeDateClock,
    juneAt,
    seed,
    seedEuroHryvniaAccounts,
    spend,
    testDb,
    TestLayer
} from '../../harness';

describe('BudgetStatusQueryService', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('has no main budget status when no budget exists', () =>
        Effect.gen(function* () {
            const budgetStatusQueryService = yield* BudgetStatusQueryService;

            expect(yield* budgetStatusQueryService.main(FINANCE_NOW)).toBeNull();
            expect(yield* budgetStatusQueryService.active(FINANCE_NOW)).toEqual([]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('returns the main budget with its calendar window, own currency symbol and spent amount', () =>
        Effect.gen(function* () {
            const budgetStatusQueryService = yield* BudgetStatusQueryService;
            const { euro, euroAccount } = yield* seedEuroHryvniaAccounts();
            const budget = yield* createFinanceBudget(euro.id, { overallLimit: convertToMicroUnits(1000) });

            yield* spend(euroAccount.id, 120, 'Spend', juneAt(5));

            const status = yield* budgetStatusQueryService.main(FINANCE_NOW);

            expect(status?.budget.id).toBe(budget.id);
            expect(status?.symbol).toBe(euro.symbol);
            expect(status?.window.periodStart).toEqual(new Date(2026, 5, 1));
            expect(status?.window.nextPeriodStart).toEqual(new Date(2026, 6, 1));
            expect(status?.projection.overall.limit).toBe(convertToMicroUnits(1000));
            expect(status?.projection.overall.spent).toBe(convertToMicroUnits(120));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('uses the new window at the first instant of a period and the old one on its last day', () =>
        Effect.gen(function* () {
            const budgetStatusQueryService = yield* BudgetStatusQueryService;
            const { euro, euroAccount } = yield* seedEuroHryvniaAccounts();

            yield* createFinanceBudget(euro.id);
            yield* spend(euroAccount.id, 50, 'Spend', new Date(2026, 5, 30, 23, 0));
            yield* spend(euroAccount.id, 70, 'Spend', new Date(2026, 6, 1, 0, 30));

            const lastDay = yield* budgetStatusQueryService.main(new Date(2026, 5, 30, 23, 59));
            const firstInstant = yield* budgetStatusQueryService.main(new Date(2026, 6, 1, 0, 0));

            expect(lastDay?.projection.overall.spent).toBe(convertToMicroUnits(50));
            expect(firstInstant?.window.periodStart).toEqual(new Date(2026, 6, 1));
            expect(firstInstant?.projection.overall.spent).toBe(convertToMicroUnits(70));
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('lists personal, household and event budgets, each in its own currency and scope', () =>
        Effect.gen(function* () {
            const budgetStatusQueryService = yield* BudgetStatusQueryService;
            const { euro, hryvnia, euroAccount } = yield* seedEuroHryvniaAccounts();
            const trip = yield* seed.tag('Trip');
            const personal = yield* createFinanceBudget(euro.id, { name: 'Personal' });
            const household = yield* createFinanceBudget(euro.id, { name: 'Household' });
            const event = yield* createFinanceBudget(hryvnia.id, {
                name: 'Trip',
                kind: BudgetKindEnum.EVENT,
                tagId: trip.id,
                startsAt: new Date(2026, 5, 10),
                endsAt: new Date(2026, 5, 20),
                overallLimit: convertToMicroUnits(30_000)
            });

            yield* testDb.$client.unsafe('UPDATE budgets SET sync_zone = ? WHERE id = ?', [HOUSEHOLD_SYNC_ZONE, household.id]);
            yield* spend(euroAccount.id, 90, 'Spend', juneAt(7));

            const statuses = yield* budgetStatusQueryService.active(FINANCE_NOW);
            const findStatus = (budgetId: number) => statuses.find(({ budget }) => budget.id === budgetId);

            expect(statuses.map(({ budget }) => budget.name).sort()).toEqual(['Household', 'Personal', 'Trip']);
            expect(findStatus(personal.id)?.projection.overall.spent).toBe(convertToMicroUnits(90));
            expect(findStatus(household.id)?.projection.overall.spent).toBe(0);
            expect(findStatus(event.id)).toMatchObject({
                symbol: hryvnia.symbol,
                window: { periodStart: new Date(2026, 5, 10) }
            });
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('excludes event budgets that have ended and event budgets that have not started yet', () =>
        Effect.gen(function* () {
            const budgetStatusQueryService = yield* BudgetStatusQueryService;
            const { hryvnia } = yield* seedEuroHryvniaAccounts();
            const trip = yield* seed.tag('Trip');
            const createEvent = (name: string, startsAt: Date, endsAt: Date) =>
                createFinanceBudget(hryvnia.id, { name, kind: BudgetKindEnum.EVENT, tagId: trip.id, startsAt, endsAt });

            yield* createEvent('Running', new Date(2026, 5, 10), new Date(2026, 5, 20));
            yield* createEvent('Starting today', new Date(2026, 5, 15), new Date(2026, 5, 25));
            yield* createEvent('Ended', new Date(2026, 4, 1), new Date(2026, 4, 5));
            yield* createEvent('Upcoming', new Date(2026, 5, 20), new Date(2026, 5, 30));

            const statuses = yield* budgetStatusQueryService.active(FINANCE_NOW);

            expect(statuses.map(({ budget }) => budget.name).sort()).toEqual(['Running', 'Starting today']);
        }).pipe(Effect.provide(TestLayer))
    );
});
