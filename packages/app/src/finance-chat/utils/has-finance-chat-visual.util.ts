import { FinanceChatToolEnum, FinanceChatVisualKindEnum } from '@budgie/finance-chat';

import { isDefined } from '@rnw-community/shared';

import type { FinanceChatSourceInterface } from '@budgie/finance-chat';

export const hasFinanceChatVisual = ({ table, tool, visual }: Pick<FinanceChatSourceInterface, 'table' | 'tool' | 'visual'>): boolean => {
    if (!isDefined(visual)) {
        return false;
    }

    if (table === true || visual.kind !== FinanceChatVisualKindEnum.AMOUNTS) {
        return true;
    }

    return !isDefined(visual.tableSummary) && (tool !== FinanceChatToolEnum.SPENDING_SUMMARY || visual.rows.length > 1);
};
