import { useLingui } from '@lingui/react/macro';
import { Text } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { PROTECTED_CAPTION_PLACEHOLDER } from '../../../@generic/constant/protected-caption-placeholder.constant';
import { useIsAmountProtected } from '../../../@generic/hook/use-is-amount-protected.hook';
import { useFormatDateRange } from '../../../i18n/hook/use-format-date-range.hook';
import { FINANCE_CHAT_TOOL_LABEL } from '../../constant/finance-chat-text.constant';
import { parseFinancePeriodLabel } from '../../utils/parse-finance-period-label.util';

import type { FinanceChatSourceInterface } from '@budgie/ai';

interface Props {
    readonly source: FinanceChatSourceInterface;
}

export const FinanceChatSourceLine = ({ source }: Props) => {
    const { t } = useLingui();
    const isProtected = useIsAmountProtected();
    const formatDateRange = useFormatDateRange();
    const period = parseFinancePeriodLabel(source.resolvedPeriod);
    const periodLabel = isDefined(period) ? formatDateRange(period) : null;
    const details = [t(FINANCE_CHAT_TOOL_LABEL[source.tool]), periodLabel, ...source.resolvedNames].filter(isDefined).join(' · ');
    const label = isProtected ? PROTECTED_CAPTION_PLACEHOLDER : t`Based on: ${details}`;

    return (
        <Text className="text-secondary-foreground text-[13px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
            {label}
        </Text>
    );
};
