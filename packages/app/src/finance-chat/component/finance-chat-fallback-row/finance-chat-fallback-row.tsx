import { useLingui } from '@lingui/react/macro';
import { Text } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { FINANCE_CHAT_FALLBACK_MESSAGE } from '../../constant/finance-chat-text.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatAssistantBubble } from '../finance-chat-assistant-bubble/finance-chat-assistant-bubble';

export const FinanceChatFallbackRow = () => {
    const { t } = useLingui();

    return (
        <FinanceChatAssistantBubble testID={FinanceChatSelector.FallbackRow}>
            <Text className="text-primary text-[16px] leading-[22px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                {t(FINANCE_CHAT_FALLBACK_MESSAGE)}
            </Text>
        </FinanceChatAssistantBubble>
    );
};
