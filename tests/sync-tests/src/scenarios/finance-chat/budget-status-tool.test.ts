import { BudgetPaceStatusEnum } from '@budgie/budget';
import {
    BudgetKindEnum,
    BudgetLimitSourceEnum,
    BudgetRolloverModeEnum,
    InstrumentTypeEnum,
    RecurringCadenceUnitEnum,
    RecurringSeriesKindEnum,
    convertToMicroUnits
} from '@budgie/contracts';
import { BudgetStatusTool } from '@budgie/finance-chat';
import { RecurringService } from '@budgie/recurring';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    createFinanceBudget,
    earn,
    FINANCE_NOW,
    financeToolTestLayer,
    freezeDateClock,
    juneAt,
    seed,
    seedEuroHryvniaAccounts,
    seedFinanceSnapshotFixture,
    seedUnquotedWallet,
    spend,
    toFieldRecord
} from '../../harness';

const toolLayer = financeToolTestLayer(BudgetStatusTool.layer);

describe('BUDGET_STATUS tool', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('shows the main budget in its own currency for the current window', () =>
        Effect.gen(function* () {
            const tool = yield* BudgetStatusTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({});

            const summary = toFieldRecord(result.summary);

            expect(summary).toMatchObject({
                limit: '€1,000.00',
                spent: '€170.00',
                can_spend_per_day: '€51.13'
            });
            expect(result.budgetPace).toBe(BudgetPaceStatusEnum.TOO_EARLY);
            expect(result.resolvedPeriod).toBe('2026-06-01..2026-06-30');
            expect(result.resolvedNames).toEqual(['Test budget']);
            expect(result.rows.map(toFieldRecord)).toMatchObject([
                { category: 'Food', pace: BudgetPaceStatusEnum.TOO_EARLY, limit: '€400.00', spent: '€130.00', left: '€270.00' }
            ]);
            expect(result.visual).toMatchObject({
                currencyCode: 'EUR',
                other: { title: 'Other', amount: 40_000_000, limit: 0 },
                rows: [
                    { title: 'Test budget', amount: 170_000_000, limit: 1_000_000_000 },
                    { title: 'Food', amount: 130_000_000, limit: 400_000_000 }
                ]
            });
            expect(result.note).toBeNull();
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('never assumes the base currency for a budget in another instrument', () =>
        Effect.gen(function* () {
            const tool = yield* BudgetStatusTool;
            const { hryvnia } = yield* seedEuroHryvniaAccounts();

            yield* createFinanceBudget(hryvnia.id);

            const result = yield* tool.run({});

            expect(result.visual).toMatchObject({ symbol: hryvnia.symbol, rows: [{ title: 'Test budget' }] });
            expect(result.visual).not.toHaveProperty('currencyCode');
            expect(result.visual).not.toHaveProperty('other');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect.each([0, 100])('matches the event budget Other row for a limit of %s', limit =>
        Effect.gen(function* () {
            const tool = yield* BudgetStatusTool;
            const { euro, food } = yield* seedFinanceSnapshotFixture();
            const trip = yield* seed.tag('Trip');
            const otherLimit = convertToMicroUnits(limit);

            yield* createFinanceBudget(euro.id, {
                name: 'Holiday',
                kind: BudgetKindEnum.EVENT,
                tagId: trip.id,
                startsAt: juneAt(1),
                endsAt: juneAt(20),
                otherLimit,
                categoryLimits: [{ categoryId: food.id, limitAmount: convertToMicroUnits(200), rolloverMode: BudgetRolloverModeEnum.NONE }]
            });

            const result = yield* tool.run({ budget: 'Holiday' });

            expect(result.visual).toMatchObject({ rows: [{ title: 'Holiday' }, { title: 'Food' }] });
            if (limit === 0) {
                expect(result.visual).not.toHaveProperty('other');
            } else {
                expect(result.visual).toMatchObject({ other: { title: 'Other', amount: 0, limit: otherLimit } });
            }
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('isolates a named category and withholds main totals when a budget or category is missing', () =>
        Effect.gen(function* () {
            const tool = yield* BudgetStatusTool;
            yield* seedFinanceSnapshotFixture();

            const found = yield* tool.run({ budget: 'test' });
            const missing = yield* tool.run({ budget: 'monthly' });
            const category = yield* tool.run({ budget: 'food' });

            expect(found.resolvedNames).toEqual(['Test budget']);
            expect(found.note).toBeNull();
            expect(missing.summary).toEqual([]);
            expect(missing.visual).toBeNull();
            expect(category.resolvedNames).toEqual(['Test budget', 'Food']);
            expect(toFieldRecord(category.summary)).toMatchObject({ left: '€270.00', limit: '€400.00' });
            expect(category.visual).toMatchObject({ rows: [{ title: 'Food' }] });
            expect(category.visual).not.toHaveProperty('other');
            expect(category.note).toBeNull();
            expect(missing.note).toBe('BUDGET_OR_CATEGORY_NOT_FOUND');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('lists candidates when several budgets match the name and prefers an exact name', () =>
        Effect.gen(function* () {
            const tool = yield* BudgetStatusTool;
            const { euro } = yield* seedEuroHryvniaAccounts();

            yield* createFinanceBudget(euro.id, { name: 'Trip' });
            yield* createFinanceBudget(euro.id, { name: 'Trip extras' });

            const ambiguous = yield* tool.run({ budget: 'tri' });
            const exact = yield* tool.run({ budget: 'trip' });

            expect(ambiguous.rows.map(toFieldRecord)).toEqual(
                expect.arrayContaining([{ candidate: 'Trip' }, { candidate: 'Trip extras' }])
            );
            expect(exact.resolvedNames).toEqual(['Trip']);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('withholds projections affected by an unpriced bill and keeps unrelated category limits', () =>
        Effect.gen(function* () {
            const tool = yield* BudgetStatusTool;
            const recurringService = yield* RecurringService;
            const { transport } = yield* seedFinanceSnapshotFixture();
            const foreign = yield* seed.instrument({ code: 'XFX', name: 'Unquoted currency', type: InstrumentTypeEnum.FIAT });

            yield* recurringService.createManual({
                kind: RecurringSeriesKindEnum.EXPENSE,
                title: 'Travel pass',
                amount: convertToMicroUnits(500),
                categoryId: transport.id,
                instrumentId: foreign.id,
                cadenceUnit: RecurringCadenceUnitEnum.MONTH,
                cadenceInterval: 1,
                anchorDate: new Date(2026, 4, 21)
            });

            const result = yield* tool.run({});
            const food = yield* tool.run({ budget: 'Food' });

            expect(result).toMatchObject({ note: 'CANNOT_CALCULATE_WITH_MISSING_EXCHANGE_RATES', summary: [], rows: [], visual: null });
            expect(food.resolvedNames).toEqual(['Test budget', 'Food']);
            expect(toFieldRecord(food.summary)).toMatchObject({ left: '€270.00' });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('withholds only budgets and categories that include an unpriced posted expense', () =>
        Effect.gen(function* () {
            const tool = yield* BudgetStatusTool;
            const { euro, food, transport } = yield* seedFinanceSnapshotFixture();
            const wallet = yield* seedUnquotedWallet();
            const trip = yield* seed.tag('Trip');

            yield* createFinanceBudget(euro.id, {
                name: 'Holiday',
                kind: BudgetKindEnum.EVENT,
                tagId: trip.id,
                startsAt: juneAt(1),
                endsAt: juneAt(20)
            });
            yield* spend(wallet.id, 500, 'Unquoted fare', juneAt(12), { categoryId: transport.id });

            expect((yield* tool.run({})).note).toBe('CANNOT_CALCULATE_WITH_MISSING_EXCHANGE_RATES');
            expect((yield* tool.run({ budget: 'Holiday' })).note).toBeNull();
            expect((yield* tool.run({ budget: 'Food' })).note).toBeNull();

            const expense = yield* spend(wallet.id, 120, 'Cafe', juneAt(13), { categoryId: food.id });
            yield* seed.transactionTag(expense.id, trip.id);

            for (const budget of ['Holiday', 'Food']) {
                const result = yield* tool.run({ budget });

                expect(result).toMatchObject({ note: 'CANNOT_CALCULATE_WITH_MISSING_EXCHANGE_RATES', summary: [], rows: [], visual: null });
            }
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('blocks only income-based limits when a received payment has no rate', () =>
        Effect.gen(function* () {
            const tool = yield* BudgetStatusTool;
            const { euro } = yield* seedFinanceSnapshotFixture();
            const wallet = yield* seedUnquotedWallet();

            yield* earn(wallet.id, 500, 'Unquoted earnings', juneAt(12));
            yield* createFinanceBudget(euro.id, { name: 'Received', limitSource: BudgetLimitSourceEnum.INCOME_RECEIVED });
            yield* createFinanceBudget(euro.id, { name: 'Expected', limitSource: BudgetLimitSourceEnum.INCOME_EXPECTED });

            expect((yield* tool.run({ budget: 'Test budget' })).note).toBeNull();

            for (const budget of ['Received', 'Expected']) {
                const result = yield* tool.run({ budget });

                expect(result.note).toBe('CANNOT_CALCULATE_WITH_MISSING_EXCHANGE_RATES');
                expect(result.visual).toBeNull();
            }
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('says there is no budget when none exists', () =>
        Effect.gen(function* () {
            const tool = yield* BudgetStatusTool;

            const result = yield* tool.run({});

            expect(result.summary).toEqual([]);
            expect(result.note).toBe('NO_BUDGET_CONFIGURED');
        }).pipe(Effect.provide(toolLayer))
    );
});
