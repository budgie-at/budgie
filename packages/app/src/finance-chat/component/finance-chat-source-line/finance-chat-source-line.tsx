import { FinanceChatToolEnum } from '@budgie/finance-chat';
import { useLingui } from '@lingui/react/macro';
import { Text } from 'react-native';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { useFormatDateRange } from '../../../i18n/hook/use-format-date-range.hook';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FINANCE_CHAT_TOOL_LABEL } from '../../constant/finance-chat-text.constant';
import { getFinanceChatSourceScope } from '../../utils/get-finance-chat-source-scope.util';

import type { FinanceChatSourceInterface } from '@budgie/finance-chat';

interface Props {
    readonly heading: string;
    readonly source: FinanceChatSourceInterface;
}

export const FinanceChatSourceLine = ({ heading, source }: Props) => {
    const { t } = useLingui();
    const formatDateRange = useFormatDateRange();
    const { periods, names } = getFinanceChatSourceScope(source, heading);
    const periodLabel = isNotEmptyArray(periods) ? periods.map(range => formatDateRange(range)).join(t` vs `) : null;
    const details = isDefined(source.insightKind)
        ? t(FINANCE_CHAT_TOOL_LABEL[FinanceChatToolEnum.MONEY_CHECK])
        : [t(FINANCE_CHAT_TOOL_LABEL[source.tool]), periodLabel, ...names].filter(isDefined).join(' · ');

    return (
        <Text
            className="text-secondary-foreground text-[13px] leading-[18px]"
            maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
        >
            {details}
        </Text>
    );
};
