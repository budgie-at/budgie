import { Trans } from '@lingui/react/macro';
import { Text } from 'react-native';

import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { FinanceChatAssistantBubble } from '../finance-chat-assistant-bubble/finance-chat-assistant-bubble';

export const FinanceChatFallbackRow = () => (
    <FinanceChatAssistantBubble testID={FinanceChatSelector.FallbackRow}>
        <Text className="text-primary text-[16px] leading-[22px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
            <Trans>I couldn’t work that out. Try rephrasing.</Trans>
        </Text>
    </FinanceChatAssistantBubble>
);
