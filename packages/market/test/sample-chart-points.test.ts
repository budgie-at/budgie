import { describe, expect, it } from '@effect/vitest';

import { sampleChartPoints } from '../src/wealth/utils/sample-chart-points.util';

import { daysBetween } from './wealth-test-kit';

const isSunday = (day: string) => new Date(`${day}T12:00:00.000Z`).getUTCDay() === 0;

const dailyPoints = (fromDay: string, toDay: string, estimatedDays: readonly string[]) =>
    daysBetween(fromDay, toDay).map(day => ({ day, units: 1, value: 1, isEstimated: estimatedDays.includes(day) }));

describe('chart point sampling', () => {
    it('keeps every day of a range up to one year', () => {
        const points = dailyPoints('2025-03-31', '2026-03-31', ['2025-06-04']);

        expect(sampleChartPoints(points)).toStrictEqual(points.map(point => ({ ...point, isSpanEstimated: point.isEstimated })));
    });

    it('keeps the first day, the last day of each ISO week and today for a two year range', () => {
        const points = dailyPoints('2024-04-02', '2026-03-31', []);
        const sampled = sampleChartPoints(points);

        expect(sampled.map(point => point.day)).toStrictEqual(
            points.map(point => point.day).filter((day, index) => index === 0 || isSunday(day) || day === '2026-03-31')
        );
        expect(sampled.at(0)?.day).toBe('2024-04-02');
        expect(sampled.at(-1)?.day).toBe('2026-03-31');
    });

    it('flags a sampled week span as estimated when any day it represents is estimated and keeps the day flag', () => {
        const sampled = sampleChartPoints(dailyPoints('2024-04-02', '2026-03-31', ['2025-06-04', '2025-06-15']));
        const flags = (day: string) => sampled.filter(point => point.day === day).map(point => [point.isEstimated, point.isSpanEstimated]);

        expect(flags('2025-06-01')).toStrictEqual([[false, false]]);
        expect(flags('2025-06-08')).toStrictEqual([[false, true]]);
        expect(flags('2025-06-15')).toStrictEqual([[true, true]]);
        expect(flags('2025-06-22')).toStrictEqual([[false, false]]);
    });
});
