import { FinanceChatVisualKindEnum } from '@budgie/finance-chat';

import { isDefined } from '@rnw-community/shared';

import { FinanceChatAmounts } from '../finance-chat-amounts/finance-chat-amounts';
import { FinanceChatMonths } from '../finance-chat-months/finance-chat-months';
import { FinanceChatSavings } from '../finance-chat-savings/finance-chat-savings';
import { FinanceChatTable } from '../finance-chat-table/finance-chat-table';

import type { FinanceChatSourceInterface } from '@budgie/finance-chat';

interface Props {
    readonly source: FinanceChatSourceInterface;
}

export const FinanceChatVisual = ({ source }: Props) => {
    const { visual } = source;

    if (!isDefined(visual)) {
        return null;
    }

    if (source.table === true) {
        return <FinanceChatTable tool={source.tool} visual={visual} />;
    }

    if (visual.kind === FinanceChatVisualKindEnum.MONTHS) {
        return <FinanceChatMonths visual={visual} />;
    }

    if (visual.kind === FinanceChatVisualKindEnum.SAVINGS) {
        return <FinanceChatSavings points={visual.points} />;
    }

    return <FinanceChatAmounts rows={visual.rows} symbol={visual.symbol} tool={source.tool} />;
};
