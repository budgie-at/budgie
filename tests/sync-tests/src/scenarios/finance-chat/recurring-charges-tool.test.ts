import { RecurringCadenceUnitEnum, RecurringSeriesKindEnum, convertToMicroUnits } from '@budgie/contracts';
import { RecurringChargesTool } from '@budgie/finance-chat';
import { RecurringService } from '@budgie/recurring';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { FINANCE_NOW, financeToolTestLayer, freezeDateClock, seedFinanceSnapshotFixture, toFieldRecord } from '../../harness';

const toolLayer = financeToolTestLayer(RecurringChargesTool.layer);

describe('RECURRING_CHARGES tool', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('lists active recurring expenses with their monthly total and next date', () =>
        Effect.gen(function* () {
            const tool = yield* RecurringChargesTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({});

            expect(toFieldRecord(result.summary)).toEqual({
                monthly_total: '€12.00',
                count: '1',
                due_count_next_14_days: '1',
                due_total: '€12.00',
                due: '2026-06-18',
                amount: '€12.00',
                name: 'NETFLIX'
            });
            expect(result.rows.map(toFieldRecord)).toEqual([
                { name: 'NETFLIX', amount: '€12.00', per_month: '€12.00', interval: '1', unit: 'month' }
            ]);
            expect(result.resolvedPeriod).toBeNull();
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('shows actual bills in due order and excludes payments outside the next fortnight', () =>
        Effect.gen(function* () {
            const tool = yield* RecurringChargesTool;
            const recurringService = yield* RecurringService;
            const { euro, euroAccount, transport } = yield* seedFinanceSnapshotFixture();

            yield* Effect.forEach([16, 29], day =>
                recurringService.createManual({
                    kind: RecurringSeriesKindEnum.EXPENSE,
                    title: `Annual bill ${day}`,
                    amount: convertToMicroUnits(120),
                    instrumentId: euro.id,
                    cadenceUnit: RecurringCadenceUnitEnum.YEAR,
                    cadenceInterval: 1,
                    anchorDate: new Date(2025, 5, day),
                    categoryId: transport.id,
                    accountId: euroAccount.id
                })
            );

            const result = yield* tool.run({});

            expect(toFieldRecord(result.summary)).toMatchObject({ due_count_next_14_days: '2', due_total: '€132.00' });
            expect(result.visual).toMatchObject({
                rows: [
                    { title: 'Annual bill 16', dueDate: new Date(2026, 5, 16), amount: convertToMicroUnits(120) },
                    { title: 'NETFLIX', dueDate: new Date(2026, 5, 18), amount: convertToMicroUnits(12) }
                ]
            });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('says so when there are no recurring expenses', () =>
        Effect.gen(function* () {
            const tool = yield* RecurringChargesTool;

            const result = yield* tool.run({});

            expect(toFieldRecord(result.summary)).toEqual({ monthly_total: '$0.00', count: '0', due_count_next_14_days: '0', due_total: '$0.00' });
            expect(result.rows).toEqual([]);
            expect(result.visual).toBeNull();
            expect(result.note).toBe('NO_ACTIVE_RECURRING_EXPENSES');
        }).pipe(Effect.provide(toolLayer))
    );
});
