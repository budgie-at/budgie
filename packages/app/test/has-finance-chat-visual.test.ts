import { FinanceChatToolEnum, FinanceChatVisualKindEnum } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';

import { hasFinanceChatVisual } from '../src/finance-chat/utils/has-finance-chat-visual.util';

const food = { title: 'Food', amount: 5, limit: null };
const single = { kind: FinanceChatVisualKindEnum.AMOUNTS, symbol: '€', rows: [food] } as const;
const several = { ...single, rows: [food, { ...food, title: 'Rent' }] };

describe('hasFinanceChatVisual', () => {
    it('shows a single spending row only as a requested table', () => {
        const tool = FinanceChatToolEnum.SPENDING_SUMMARY;

        expect(hasFinanceChatVisual({ tool, visual: single })).toBe(false);
        expect(hasFinanceChatVisual({ tool, visual: single, table: true })).toBe(true);
        expect(hasFinanceChatVisual({ tool, visual: several })).toBe(true);
    });

    it('keeps single rows of other answers and skips sources without a visual', () => {
        expect(hasFinanceChatVisual({ tool: FinanceChatToolEnum.BUDGET_STATUS, visual: single })).toBe(true);
        expect(hasFinanceChatVisual({ tool: FinanceChatToolEnum.BUDGET_STATUS, visual: null, table: true })).toBe(false);
    });

    it('shows a verified comparison or hypothetical cut only as a requested table', () => {
        const visual = { ...several, tableSummary: 'Savings' };

        for (const tool of [FinanceChatToolEnum.COMPARE_PERIODS, FinanceChatToolEnum.SPENDING_SUMMARY]) {
            expect(hasFinanceChatVisual({ tool, visual })).toBe(false);
            expect(hasFinanceChatVisual({ tool, visual, table: true })).toBe(true);
        }
    });
});
