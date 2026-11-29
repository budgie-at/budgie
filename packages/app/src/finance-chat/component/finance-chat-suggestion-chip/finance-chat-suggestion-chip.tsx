import { useLingui } from '@lingui/react/macro';
import { Text } from 'react-native';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { cn } from '../../../@generic/utils/cn.util';
import { testID } from '../../../@generic/utils/test-id.util';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';
import { runFinanceChatConversation } from '../../utils/run-finance-chat-conversation.util';

import type { MessageDescriptor } from '@lingui/core';

interface Props {
    readonly descriptor: MessageDescriptor;
    readonly index: number;
    readonly isDisabled: boolean;
}

export const FinanceChatSuggestionChip = ({ descriptor, index, isDisabled }: Props) => {
    const { t } = useLingui();
    const question = t(descriptor);
    const accessibilityState = { disabled: isDisabled };

    const handlePress = () => {
        runFinanceChatConversation(service => service.ask(question));
    };

    return (
        <HapticPressable
            accessibilityRole="button"
            accessibilityState={accessibilityState}
            className={cn('rounded-full bg-surface-disc px-[14px] py-[10px]', isDisabled && 'opacity-40')}
            disabled={isDisabled}
            onPress={handlePress}
            {...testID(FinanceChatSelector.Suggestion(index))}
        >
            <Text className="text-primary text-[15px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                {question}
            </Text>
        </HapticPressable>
    );
};
