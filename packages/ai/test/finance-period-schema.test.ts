import { describe, expect, it } from '@effect/vitest';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { FinancePeriodSchema } from '../src/finance-chat/constant/finance-period-schema.constant';

const isValidPeriod = (input: unknown): boolean => Option.isSome(Schema.decodeUnknownOption(FinancePeriodSchema)(input));

describe('FinancePeriodSchema', () => {
    it('accepts every preset except LAST_N_DAYS as a plain string', () => {
        expect(isValidPeriod('THIS_WEEK')).toBe(true);
        expect(isValidPeriod('LAST_QUARTER')).toBe(true);
        expect(isValidPeriod('LAST_YEAR')).toBe(true);
        expect(isValidPeriod('LAST_N_DAYS')).toBe(false);
    });

    it('accepts LAST_N_DAYS only with a day count from 1 to 366', () => {
        expect(isValidPeriod({ period: 'LAST_N_DAYS', days: 30 })).toBe(true);
        expect(isValidPeriod({ period: 'LAST_N_DAYS', days: 0 })).toBe(false);
        expect(isValidPeriod({ period: 'LAST_N_DAYS', days: 367 })).toBe(false);
        expect(isValidPeriod({ period: 'LAST_N_DAYS', days: 1.5 })).toBe(false);
    });

    it('accepts an explicit ISO date range and rejects other date formats', () => {
        expect(isValidPeriod({ from: '2025-10-01', to: '2025-10-31' })).toBe(true);
        expect(isValidPeriod({ from: '10/01/2025', to: '2025-10-31' })).toBe(false);
        expect(isValidPeriod({ from: '2025-10-01' })).toBe(false);
    });

    it('rejects dates that do not exist on the calendar', () => {
        expect(isValidPeriod({ from: '2025-02-30', to: '2025-03-10' })).toBe(false);
        expect(isValidPeriod({ from: '2025-01-01', to: '2025-13-01' })).toBe(false);
        expect(isValidPeriod({ from: '2025-04-01', to: '2025-04-31' })).toBe(false);
        expect(isValidPeriod({ from: '2025-00-10', to: '2025-03-10' })).toBe(false);
        expect(isValidPeriod({ from: '2025-01-00', to: '2025-03-10' })).toBe(false);
    });

    it('accepts February 29 only in leap years', () => {
        expect(isValidPeriod({ from: '2024-02-29', to: '2024-03-01' })).toBe(true);
        expect(isValidPeriod({ from: '2025-02-01', to: '2025-02-29' })).toBe(false);
    });

    it('requires the range to start on or before its end', () => {
        expect(isValidPeriod({ from: '2025-10-31', to: '2025-10-01' })).toBe(false);
        expect(isValidPeriod({ from: '2025-10-15', to: '2025-10-15' })).toBe(true);
    });

    it('rejects unknown presets', () => {
        expect(isValidPeriod('TOMORROW')).toBe(false);
    });
});
