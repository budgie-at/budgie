import { View } from 'react-native';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { isEnumValue } from '../../../@generic/type-guard/is-enum-value.type-guard';
import { FinanceChatQuickReplyEnum } from '../../enum/finance-chat-quick-reply.enum';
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

    const actions = quickReplies.values.filter(reply => isEnumValue(reply.value, FinanceChatQuickReplyEnum));
    const suggestions = quickReplies.values.filter(reply => !isEnumValue(reply.value, FinanceChatQuickReplyEnum));
    const groups = [actions, suggestions].filter(isNotEmptyArray);

    return (
        <View className="max-w-full gap-y-[16px] pt-[8px]">
            {groups.map(group => (
                <View key={group[0].value} className="flex-row flex-wrap items-center gap-[8px]">
                    {group.map((reply, index) => (
                        <FinanceChatQuickReply key={reply.value} reply={reply} index={index} quickRepliesProps={quickRepliesProps} />
                    ))}
                </View>
            ))}
        </View>
    );
};
