import { FinanceChatMessageKindEnum } from '@budgie/finance-chat';

import { FinanceChatAssistantRow } from '../finance-chat-assistant-row/finance-chat-assistant-row';
import { FinanceChatErrorRow } from '../finance-chat-error-row/finance-chat-error-row';
import { FinanceChatFallbackRow } from '../finance-chat-fallback-row/finance-chat-fallback-row';
import { FinanceChatModelSwitchRow } from '../finance-chat-model-switch-row/finance-chat-model-switch-row';
import { FinanceChatUnsupportedLanguageRow } from '../finance-chat-unsupported-language-row/finance-chat-unsupported-language-row';
import { FinanceChatUserRow } from '../finance-chat-user-row/finance-chat-user-row';

import type { FinanceChatMessage } from '@budgie/finance-chat';
import type { ReactElement } from 'react';

interface Props {
    readonly message: FinanceChatMessage;
}

export const FinanceChatRow = ({ message }: Props): ReactElement => {
    switch (message.kind) {
        case FinanceChatMessageKindEnum.USER: {
            return <FinanceChatUserRow text={message.text} />;
        }
        case FinanceChatMessageKindEnum.ASSISTANT: {
            return <FinanceChatAssistantRow text={message.text} sources={message.sources} />;
        }
        case FinanceChatMessageKindEnum.FALLBACK: {
            return <FinanceChatFallbackRow id={message.id} />;
        }
        case FinanceChatMessageKindEnum.UNSUPPORTED_LANGUAGE: {
            return <FinanceChatUnsupportedLanguageRow id={message.id} />;
        }
        case FinanceChatMessageKindEnum.ERROR: {
            return <FinanceChatErrorRow id={message.id} failure={message.failure} />;
        }
        case FinanceChatMessageKindEnum.MODEL_SWITCH:
        default: {
            return <FinanceChatModelSwitchRow model={message.model} />;
        }
    }
};
