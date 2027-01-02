import { FinanceChatToolEnum, FinanceChatVisualKindEnum } from '@budgie/finance-chat';

import { isDefined } from '@rnw-community/shared';

import type { FinanceChatSourceInterface } from '@budgie/finance-chat';

export const hasFinanceChatVisual = ({ table, tool, visual }: Pick<FinanceChatSourceInterface, 'table' | 'tool' | 'visual'>): boolean => {
    if (!isDefined(visual)) {
        return false;
    }

    return (
        table === true ||
        tool !== FinanceChatToolEnum.SPENDING_SUMMARY ||
        visual.kind !== FinanceChatVisualKindEnum.AMOUNTS ||
        visual.rows.length > 1
    );
};
