import { describe, expect, it } from '@effect/vitest';

import { getFinanceChatSourceScope } from '../src/finance-chat/utils/get-finance-chat-source-scope.util';

const periods = [{ from: new Date(2026, 11, 10), to: new Date(2027, 0, 9) }];
const resolvedNames = ['Everyday Essentials', 'Groceries'];

describe('getFinanceChatSourceScope', () => {
    it('leaves out the period and names that the table heading states', () => {
        const heading = 'Category budget · Everyday Essentials · Groceries\nDec 10, 2026 – Jan 9, 2027 · USD';

        expect(getFinanceChatSourceScope({ table: true, periods, resolvedNames }, heading)).toEqual({ periods: [], names: [] });
    });

    it('keeps filters that the table heading does not state in full', () => {
        const heading = 'Spending by category\nJan 1 – 31, 2027 · USD';

        expect(getFinanceChatSourceScope({ table: true, periods, resolvedNames: ['Cat', 'Spending'] }, heading).names).toEqual([
            'Cat',
            'Spending'
        ]);
    });

    it('keeps the period and names of an ordinary answer', () => {
        expect(getFinanceChatSourceScope({ periods, resolvedNames }, resolvedNames.join(' · '))).toEqual({
            periods,
            names: resolvedNames
        });
    });
});
