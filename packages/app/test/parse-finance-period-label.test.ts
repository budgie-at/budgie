import { format } from 'date-fns/format';
import { describe, expect, it } from 'vitest';

import { isWholeMonthRange } from '../src/@generic/utils/date/is-whole-month-range.util';
import { parseFinancePeriodLabel } from '../src/finance-chat/utils/parse-finance-period-label.util';

describe('parseFinancePeriodLabel', () => {
    it('parses a tool period label into a local day range that covers whole days', () => {
        const range = parseFinancePeriodLabel('2026-10-05..2026-10-12');

        expect(range).not.toBeNull();
        expect(format(range?.from ?? new Date(0), 'yyyy-MM-dd HH:mm:ss.SSS')).toBe('2026-10-05 00:00:00.000');
        expect(format(range?.to ?? new Date(0), 'yyyy-MM-dd HH:mm:ss.SSS')).toBe('2026-10-12 23:59:59.999');
    });

    it('produces a range the app formatter recognises as a whole month', () => {
        const range = parseFinancePeriodLabel('2026-10-01..2026-10-31');

        expect(isWholeMonthRange(range?.from ?? new Date(0), range?.to ?? new Date(0))).toBe(true);
    });

    it.each([null, '', 'last month', '2026-10-01', '2026-13-40..2026-14-50', '2026-10-01..'])('returns null for %s', label => {
        expect(parseFinancePeriodLabel(label)).toBeNull();
    });
});
