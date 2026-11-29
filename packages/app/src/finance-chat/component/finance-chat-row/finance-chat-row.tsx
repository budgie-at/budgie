import { FinanceChatMessageKindEnum } from '../../enum/finance-chat-message-kind.enum';
import { FinanceChatAssistantRow } from '../finance-chat-assistant-row/finance-chat-assistant-row';
import { FinanceChatErrorRow } from '../finance-chat-error-row/finance-chat-error-row';
import { FinanceChatFallbackRow } from '../finance-chat-fallback-row/finance-chat-fallback-row';
import { FinanceChatModelSwitchRow } from '../finance-chat-model-switch-row/finance-chat-model-switch-row';
import { FinanceChatStreamingBubble } from '../finance-chat-streaming-bubble/finance-chat-streaming-bubble';
import { FinanceChatToolProgressRow } from '../finance-chat-tool-progress-row/finance-chat-tool-progress-row';
import { FinanceChatUnsupportedLanguageRow } from '../finance-chat-unsupported-language-row/finance-chat-unsupported-language-row';
import { FinanceChatUserRow } from '../finance-chat-user-row/finance-chat-user-row';

import type { FinanceChatListItem } from '../../type/finance-chat-list-item.type';

interface Props {
    readonly item: FinanceChatListItem;
}

export const FinanceChatRow = ({ item }: Props) => {
    switch (item.kind) {
        case FinanceChatMessageKindEnum.USER: {
            return <FinanceChatUserRow text={item.text} />;
        }
        case FinanceChatMessageKindEnum.ASSISTANT: {
            return <FinanceChatAssistantRow text={item.text} sources={item.sources} />;
        }
        case FinanceChatMessageKindEnum.FALLBACK: {
            return <FinanceChatFallbackRow id={item.id} />;
        }
        case FinanceChatMessageKindEnum.UNSUPPORTED_LANGUAGE: {
            return <FinanceChatUnsupportedLanguageRow id={item.id} model={item.model} />;
        }
        case FinanceChatMessageKindEnum.ERROR: {
            return <FinanceChatErrorRow id={item.id} failure={item.failure} />;
        }
        case FinanceChatMessageKindEnum.MODEL_SWITCH: {
            return <FinanceChatModelSwitchRow model={item.model} />;
        }
        case FinanceChatMessageKindEnum.TOOL_PROGRESS: {
            return <FinanceChatToolProgressRow tool={item.tool} />;
        }
        case FinanceChatMessageKindEnum.STREAMING: {
            return <FinanceChatStreamingBubble />;
        }
        default: {
            return null;
        }
    }
};
