import { FinanceChatToolEnum, FinanceChatVisualKindEnum } from '@budgie/finance-chat';
import { useLingui } from '@lingui/react/macro';

import { isDefined } from '@rnw-community/shared';

import { FinanceChatAmounts } from '../finance-chat-amounts/finance-chat-amounts';
import { FinanceChatMonths } from '../finance-chat-months/finance-chat-months';

import type { FinanceChatSourceInterface } from '@budgie/finance-chat';

interface Props {
    readonly source: FinanceChatSourceInterface;
}

export const FinanceChatVisual = ({ source }: Props) => {
    const { t } = useLingui();
    const { visual } = source;

    if (!isDefined(visual)) {
        return null;
    }

    if (visual.kind === FinanceChatVisualKindEnum.MONTHS) {
        return <FinanceChatMonths months={visual.months} average={visual.average} symbol={visual.symbol} />;
    }

    const heading = source.tool === FinanceChatToolEnum.RECURRING_CHARGES ? t`Monthly equivalents` : null;

    return <FinanceChatAmounts rows={visual.rows} symbol={visual.symbol} heading={heading} />;
};
