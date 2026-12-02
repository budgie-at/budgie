import { describe, expect, it } from '@effect/vitest';
import { format } from 'date-fns/format';

import { FinancePeriodEnum } from '../src/engine/enum/finance-period.enum';
import { resolveFinancePeriod } from '../src/tool/utils/resolve-finance-period.util';

import type { FinancePeriod } from '../src/engine/constant/finance-period-schema.constant';

const MONDAY_NOON = new Date(2026, 5, 15, 12);
const NEW_YEAR_MORNING = new Date(2026, 0, 1, 9);
const AFTER_DST_END = new Date(2026, 10, 3, 12);

const describePeriod = (period: FinancePeriod, now: Date) => {
    const { from, to, isToDate, label } = resolveFinancePeriod(period, now);

    return { from: format(from, 'yyyy-MM-dd'), to: format(to, 'yyyy-MM-dd'), isToDate, label };
};

describe('resolveFinancePeriod', () => {
    it.each([
        [FinancePeriodEnum.THIS_WEEK, '2026-06-15', '2026-06-21', true],
        [FinancePeriodEnum.LAST_WEEK, '2026-06-08', '2026-06-14', false],
        [FinancePeriodEnum.THIS_MONTH, '2026-06-01', '2026-06-30', true],
        [FinancePeriodEnum.LAST_MONTH, '2026-05-01', '2026-05-31', false],
        [FinancePeriodEnum.THIS_QUARTER, '2026-04-01', '2026-06-30', true],
        [FinancePeriodEnum.LAST_QUARTER, '2026-01-01', '2026-03-31', false],
        [FinancePeriodEnum.THIS_YEAR, '2026-01-01', '2026-12-31', true],
        [FinancePeriodEnum.LAST_YEAR, '2025-01-01', '2025-12-31', false]
    ] as const)('resolves %s on Monday 2026-06-15', (period, from, to, isToDate) => {
        expect(describePeriod(period, MONDAY_NOON)).toEqual({ from, to, isToDate, label: `${from}..${to}` });
    });

    it('resolves the last n days up to and including today', () => {
        expect(describePeriod({ period: FinancePeriodEnum.LAST_N_DAYS, days: 7 }, MONDAY_NOON)).toEqual({
            from: '2026-06-09',
            to: '2026-06-15',
            isToDate: true,
            label: '2026-06-09..2026-06-15'
        });
        expect(describePeriod({ period: FinancePeriodEnum.LAST_N_DAYS, days: 1 }, MONDAY_NOON).from).toBe('2026-06-15');
    });

    it('keeps an explicit past range and clamps a range that ends in the future to today', () => {
        expect(describePeriod({ from: '2026-05-10', to: '2026-05-20' }, MONDAY_NOON)).toEqual({
            from: '2026-05-10',
            to: '2026-05-20',
            isToDate: false,
            label: '2026-05-10..2026-05-20'
        });
        expect(describePeriod({ from: '2026-06-01', to: '2026-12-31' }, MONDAY_NOON)).toEqual({
            from: '2026-06-01',
            to: '2026-06-15',
            isToDate: true,
            label: '2026-06-01..2026-06-15'
        });
    });

    it('keeps a range that starts in the future as requested', () => {
        expect(describePeriod({ from: '2026-07-01', to: '2026-07-31' }, MONDAY_NOON)).toEqual({
            from: '2026-07-01',
            to: '2026-07-31',
            isToDate: false,
            label: '2026-07-01..2026-07-31'
        });
    });

    it('crosses the year boundary for the last month, quarter and week', () => {
        expect(describePeriod(FinancePeriodEnum.LAST_MONTH, NEW_YEAR_MORNING)).toMatchObject({ from: '2025-12-01', to: '2025-12-31' });
        expect(describePeriod(FinancePeriodEnum.LAST_QUARTER, NEW_YEAR_MORNING)).toMatchObject({ from: '2025-10-01', to: '2025-12-31' });
        expect(describePeriod(FinancePeriodEnum.THIS_WEEK, NEW_YEAR_MORNING)).toMatchObject({ from: '2025-12-29', to: '2026-01-04' });
        expect(describePeriod(FinancePeriodEnum.LAST_WEEK, NEW_YEAR_MORNING)).toMatchObject({ from: '2025-12-22', to: '2025-12-28' });
    });

    it('starts at local midnight and ends at the last millisecond of the day across a DST change', () => {
        const { from, to } = resolveFinancePeriod(FinancePeriodEnum.THIS_MONTH, AFTER_DST_END);

        expect([from.getDate(), from.getHours(), from.getMinutes()]).toEqual([1, 0, 0]);
        expect([to.getDate(), to.getHours(), to.getMinutes(), to.getSeconds(), to.getMilliseconds()]).toEqual([30, 23, 59, 59, 999]);
    });
});
