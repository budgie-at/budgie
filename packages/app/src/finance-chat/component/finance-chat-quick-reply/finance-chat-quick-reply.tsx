import { Text } from 'react-native';

import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/max-font-size-multiplier.constant';
import { isEnumValue } from '../../../@generic/type-guard/is-enum-value.type-guard';
import { testID } from '../../../@generic/utils/test-id.util';
import { FinanceChatQuickReplyEnum } from '../../enum/finance-chat-quick-reply.enum';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { QuickRepliesProps, Reply } from 'react-native-gifted-chat';

interface Props {
    readonly reply: Reply;
    readonly index: number;
    readonly quickRepliesProps: QuickRepliesProps<FinanceGiftedMessageInterface>;
}

export const FinanceChatQuickReply = ({ reply, index, quickRepliesProps }: Props) => {
    const selector = isEnumValue(reply.value, FinanceChatQuickReplyEnum)
        ? FinanceChatSelector.QuickReply(reply.value)
        : FinanceChatSelector.Suggestion(index);

    const handlePress = () => {
        quickRepliesProps.onQuickReply?.([reply]);
    };

    return (
        <HapticPressable
            accessibilityLabel={reply.title}
            accessibilityRole="button"
            className="min-h-[44px] max-w-full justify-center rounded-full bg-surface-disc px-[14px] py-[10px]"
            onPress={handlePress}
            {...testID(selector)}
        >
            <Text className="text-primary text-[15px]" maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}>
                {reply.title}
            </Text>
        </HapticPressable>
    );
};
