import { useLingui } from '@lingui/react/macro';
import { Text, View } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { FINANCE_CHAT_FALLBACK_MESSAGE } from '../../constant/finance-chat-text.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatAssistantBubble } from '../finance-chat-assistant-bubble/finance-chat-assistant-bubble';
import { FinanceChatFollowUpSuggestions } from '../finance-chat-follow-up-suggestions/finance-chat-follow-up-suggestions';

interface Props {
    readonly id: string;
}

export const FinanceChatFallbackRow = ({ id }: Props) => {
    const { t } = useLingui();

    return (
        <View testID={FinanceChatSelector.FallbackRow}>
            <FinanceChatAssistantBubble>
                <Text className="text-primary text-[16px] leading-[22px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                    {t(FINANCE_CHAT_FALLBACK_MESSAGE)}
                </Text>
            </FinanceChatAssistantBubble>
            <FinanceChatFollowUpSuggestions id={id} />
        </View>
    );
};
