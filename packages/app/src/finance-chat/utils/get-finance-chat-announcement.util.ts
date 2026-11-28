import {
    FINANCE_CHAT_FAILURE_MESSAGE,
    FINANCE_CHAT_FALLBACK_MESSAGE,
    FINANCE_CHAT_UNSUPPORTED_LANGUAGE_MESSAGE
} from '../constant/finance-chat-text.constant';
import { FinanceChatMessageKindEnum } from '../enum/finance-chat-message-kind.enum';

import type { FinanceChatMessage } from '../type/finance-chat-message.type';
import type { MessageDescriptor } from '@lingui/core';

export const getFinanceChatAnnouncement = (
    message: FinanceChatMessage,
    translate: (descriptor: MessageDescriptor) => string
): string | null => {
    if (message.kind === FinanceChatMessageKindEnum.ASSISTANT) {
        return message.text;
    }

    if (message.kind === FinanceChatMessageKindEnum.FALLBACK) {
        return translate(FINANCE_CHAT_FALLBACK_MESSAGE);
    }

    if (message.kind === FinanceChatMessageKindEnum.UNSUPPORTED_LANGUAGE) {
        return translate(FINANCE_CHAT_UNSUPPORTED_LANGUAGE_MESSAGE);
    }

    if (message.kind === FinanceChatMessageKindEnum.ERROR) {
        return translate(FINANCE_CHAT_FAILURE_MESSAGE[message.failure]);
    }

    return null;
};
