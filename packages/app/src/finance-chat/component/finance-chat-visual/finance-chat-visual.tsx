import { FinanceChatVisualKindEnum } from '@budgie/finance-chat';

import { isDefined } from '@rnw-community/shared';

import { FinanceChatAmounts } from '../finance-chat-amounts/finance-chat-amounts';
import { FinanceChatMonths } from '../finance-chat-months/finance-chat-months';

import type { FinanceChatSourceInterface } from '@budgie/finance-chat';

interface Props {
    readonly source: FinanceChatSourceInterface;
}

export const FinanceChatVisual = ({ source }: Props) => {
    const { visual } = source;

    if (!isDefined(visual)) {
        return null;
    }

    if (visual.kind === FinanceChatVisualKindEnum.MONTHS) {
        return <FinanceChatMonths months={visual.months} average={visual.average} symbol={visual.symbol} />;
    }

    return <FinanceChatAmounts rows={visual.rows} symbol={visual.symbol} tool={source.tool} />;
};
