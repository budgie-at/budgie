import { UserIconNameEnum } from '@budgie/contracts';
import { Text } from 'react-native';

import { Button } from '../../../@generic/component/button/button';
import { HapticPressable } from '../../../@generic/component/haptic-pressable/haptic-pressable';
import { isEnumValue } from '../../../@generic/type-guard/is-enum-value.type-guard';
import { testID } from '../../../@generic/utils/test-id.util';
import { FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER } from '../../constant/finance-chat-max-font-size-multiplier.constant';
import { FinanceChatQuickReplyEnum } from '../../enum/finance-chat-quick-reply.enum';
import { FinanceChatSelector } from '../../selector/finance-chat.selector';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { QuickRepliesProps, Reply } from 'react-native-gifted-chat';

interface Props {
    readonly reply: Reply;
    readonly index: number;
    readonly quickRepliesProps: QuickRepliesProps<FinanceGiftedMessageInterface>;
}

const ACTION_ICON: Record<FinanceChatQuickReplyEnum, UserIconNameEnum> = {
    [FinanceChatQuickReplyEnum.RETRY]: UserIconNameEnum.RotateCcw,
    [FinanceChatQuickReplyEnum.NEW_CHAT]: UserIconNameEnum.SquarePen,
    [FinanceChatQuickReplyEnum.SWITCH_TO_APPLE_FOUNDATION]: UserIconNameEnum.ArrowLeftRight,
    [FinanceChatQuickReplyEnum.SWITCH_TO_QWEN_1_7B]: UserIconNameEnum.ArrowLeftRight
};

export const FinanceChatQuickReply = ({ reply, index, quickRepliesProps }: Props) => {
    const handlePress = () => {
        quickRepliesProps.onQuickReply?.([reply]);
    };

    if (isEnumValue(reply.value, FinanceChatQuickReplyEnum)) {
        return (
            <Button
                className="min-h-[38px] rounded-full px-[14px] py-0"
                content={reply.title}
                leftIcon={ACTION_ICON[reply.value]}
                maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}
                size="sm"
                variant="positive"
                onPress={handlePress}
                testID={FinanceChatSelector.QuickReply(reply.value)}
            />
        );
    }

    return (
        <HapticPressable
            accessibilityLabel={reply.title}
            accessibilityRole="button"
            className="min-h-[44px] max-w-full justify-center rounded-full border border-surface-separator dark:border-secondary-foreground/40 px-[14px] py-[10px]"
            onPress={handlePress}
            {...testID(FinanceChatSelector.Suggestion(index))}
        >
            <Text className="text-primary text-[15px]" maxFontSizeMultiplier={FINANCE_CHAT_MAX_FONT_SIZE_MULTIPLIER}>
                {reply.title}
            </Text>
        </HapticPressable>
    );
};
