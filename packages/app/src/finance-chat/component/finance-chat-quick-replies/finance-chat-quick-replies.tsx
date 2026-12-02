import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { FinanceChatQuickReply } from '../finance-chat-quick-reply/finance-chat-quick-reply';

import type { FinanceGiftedMessageInterface } from '../../interface/finance-gifted-message.interface';
import type { QuickRepliesProps } from 'react-native-gifted-chat';

interface Props {
    readonly quickRepliesProps: QuickRepliesProps<FinanceGiftedMessageInterface>;
}

export const FinanceChatQuickReplies = ({ quickRepliesProps }: Props) => {
    const { currentMessage, nextMessage } = quickRepliesProps;
    const { quickReplies } = currentMessage;
    const { _id: nextMessageId } = nextMessage ?? {};
    const hasNextMessage = Boolean(nextMessageId);

    if (!isDefined(quickReplies) || (hasNextMessage && quickReplies.keepIt !== true)) {
        return null;
    }

    return (
        <View className="max-w-full flex-row flex-wrap gap-[8px] pt-[8px]">
            {quickReplies.values.map((reply, index) => (
                <FinanceChatQuickReply key={`${reply.value}-${index}`} reply={reply} index={index} quickRepliesProps={quickRepliesProps} />
            ))}
        </View>
    );
};
