import { RecurringChargesTool } from '@app/finance-chat/tool/recurring-charges-tool.service';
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

            expect(toFieldRecord(result.summary)).toEqual({ monthly_total: '€12.00', count: '1' });
            expect(result.rows.map(toFieldRecord)).toEqual([
                { name: 'NETFLIX', amount: '€12.00', per_month: '€12.00', interval: '1', unit: 'month', next: '2026-05-18' }
            ]);
            expect(result.resolvedPeriod).toBeNull();
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('says so when there are no recurring expenses', () =>
        Effect.gen(function* () {
            const tool = yield* RecurringChargesTool;

            const result = yield* tool.run({});

            expect(toFieldRecord(result.summary)).toEqual({ monthly_total: '$0.00', count: '0' });
            expect(result.rows).toEqual([]);
            expect(result.note).toContain('no active recurring expenses');
        }).pipe(Effect.provide(toolLayer))
    );
});
