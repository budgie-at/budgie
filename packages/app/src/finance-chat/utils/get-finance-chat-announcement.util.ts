import { FinanceChatMessageKindEnum } from '@budgie/finance-chat';

import { FINANCE_CHAT_FALLBACK_MESSAGE, FINANCE_CHAT_UNSUPPORTED_LANGUAGE_MESSAGE } from '../constant/finance-chat-text.constant';

import { getFinanceChatErrorMessage } from './get-finance-chat-error-message.util';

import type { FinanceChatMessage } from '@budgie/finance-chat';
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
        return translate(getFinanceChatErrorMessage(message));
    }

    return null;
};
