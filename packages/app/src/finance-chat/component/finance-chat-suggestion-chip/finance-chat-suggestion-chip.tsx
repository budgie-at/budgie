import { useLingui } from '@lingui/react/macro';
import { Keyboard, Text } from 'react-native';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { testID } from '../../../@generic/utils/test-id.util';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { runFinanceChatConversation } from '../../utils/run-finance-chat-conversation.util';

import type { MessageDescriptor } from '@lingui/core';

interface Props {
    readonly descriptor: MessageDescriptor;
    readonly index: number;
}

export const FinanceChatSuggestionChip = ({ descriptor, index }: Props) => {
    const { t } = useLingui();
    const question = t(descriptor);

    const handlePress = () => {
        Keyboard.dismiss();
        runFinanceChatConversation(service => service.ask(question));
    };

    return (
        <HapticPressable
            accessibilityRole="button"
            className="min-h-[44px] justify-center rounded-full border border-surface-separator dark:border-secondary-foreground/40 px-[14px] py-[10px]"
            onPress={handlePress}
            {...testID(FinanceChatSelector.Suggestion(index))}
        >
            <Text className="text-primary text-[15px]" maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
                {question}
            </Text>
        </HapticPressable>
    );
};
