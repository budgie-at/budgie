import { FINANCE_TOOL_PERIOD_VERSUS, parseFinancePeriodLabel } from '@budgie/finance-chat';
import { useLingui } from '@lingui/react/macro';
import { Text } from 'react-native';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { useFormatDateRange } from '../../../i18n/hook/use-format-date-range.hook';
import { FINANCE_CHAT_TOOL_LABEL } from '../../constant/finance-chat-text.constant';

import type { FinanceChatSourceInterface } from '@budgie/finance-chat';

interface Props {
    readonly source: FinanceChatSourceInterface;
}

export const FinanceChatSourceLine = ({ source }: Props) => {
    const { t } = useLingui();
    const formatDateRange = useFormatDateRange();
    const periodRanges = (source.resolvedPeriod ?? '')
        .split(FINANCE_TOOL_PERIOD_VERSUS)
        .map(label => parseFinancePeriodLabel(label))
        .filter(isDefined);
    const periodLabel = isNotEmptyArray(periodRanges) ? periodRanges.map(range => formatDateRange(range)).join(t` vs `) : null;
    const details = [t(FINANCE_CHAT_TOOL_LABEL[source.tool]), periodLabel, ...source.resolvedNames].filter(isDefined).join(' · ');

    return (
        <Text className="text-secondary-foreground text-[13px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
            {details}
        </Text>
    );
};
