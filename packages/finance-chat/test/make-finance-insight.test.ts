import { LanguageEnum } from '@budgie/contracts';
import { afterEach, describe, expect, it } from '@effect/vitest';

import { FinanceInsightKindEnum } from '../src/engine/enum/finance-insight-kind.enum';
import { makeFinanceInsight } from '../src/tool/utils/make-finance-insight.util';

const formatRange = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, 'formatRange') ?? {};
const readRange = (language: LanguageEnum, from: Date, to: Date) =>
    makeFinanceInsight(
        {
            now: to,
            language,
            instrumentId: 1,
            symbol: '€',
            currencyCode: 'EUR',
            isRunwayCryptoIncluded: false,
            formatPlanAmount: String,
            formatAmount: String
        },
        { kind: FinanceInsightKindEnum.CHANGE, today: '2027-01-02' }
    ).range({ from, to });
const newYear = new Date(2027, 0, 1);
const today = new Date(2027, 0, 2, 23, 59, 59, 999);

describe('Compact insight dates', () => {
    afterEach(() => void Object.defineProperty(Intl.DateTimeFormat.prototype, 'formatRange', formatRange));

    it('names both bounds and the year, and a single day once', () => {
        expect(readRange(LanguageEnum.EN, newYear, today)).toBe('Jan 1 – 2, 2027');
        expect(readRange(LanguageEnum.EN, new Date(2026, 7, 1), today)).toBe('Aug 1, 2026 – Jan 2, 2027');
        expect(readRange(LanguageEnum.EN, newYear, new Date(2027, 0, 1, 23, 59, 59, 999))).toBe('Jan 1, 2027');
    });

    it('keeps the same facts where the engine has no formatRange, as in Hermes', () => {
        Reflect.deleteProperty(Intl.DateTimeFormat.prototype, 'formatRange');

        expect(readRange(LanguageEnum.EN, newYear, today)).toBe('Jan 1 – Jan 2, 2027');
        expect(readRange(LanguageEnum.DE, newYear, today)).toBe('1. Jan. – 2. Jan. 2027');
        expect(readRange(LanguageEnum.EN, new Date(2026, 7, 1), today)).toBe('Aug 1, 2026 – Jan 2, 2027');
        expect(readRange(LanguageEnum.EN, newYear, new Date(2027, 0, 1, 23, 59, 59, 999))).toBe('Jan 1, 2027');
    });
});
