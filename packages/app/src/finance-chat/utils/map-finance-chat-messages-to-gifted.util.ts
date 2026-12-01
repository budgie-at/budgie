import { FinanceChatMessageKindEnum } from '@budgie/finance-chat';

import { ASSISTANT_CHAT_ACTOR, USER_CHAT_ACTOR } from '../constant/finance-chat-actor.constant';

import type { FinanceGiftedMessageInterface } from '../interface/finance-gifted-message.interface';
import type { FinanceChatMessage } from '@budgie/finance-chat';

const getMessageText = (message: FinanceChatMessage): string => {
    if (message.kind === FinanceChatMessageKindEnum.USER || message.kind === FinanceChatMessageKindEnum.ASSISTANT) {
        return message.text;
    }

    return '';
};

export const mapFinanceChatMessagesToGifted = (messages: readonly FinanceChatMessage[]): FinanceGiftedMessageInterface[] =>
    [...messages].reverse().map(financeMessage => ({
        _id: financeMessage.id,
        text: getMessageText(financeMessage),
        createdAt: 0,
        user: financeMessage.kind === FinanceChatMessageKindEnum.USER ? USER_CHAT_ACTOR : ASSISTANT_CHAT_ACTOR,
        financeMessage
    }));
