import { FinanceChatMessageKindEnum } from '../../enum/finance-chat-message-kind.enum';
import { FinanceChatAssistantRow } from '../finance-chat-assistant-row/finance-chat-assistant-row';
import { FinanceChatErrorRow } from '../finance-chat-error-row/finance-chat-error-row';
import { FinanceChatFallbackRow } from '../finance-chat-fallback-row/finance-chat-fallback-row';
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
            return <FinanceChatFallbackRow />;
        }
        case FinanceChatMessageKindEnum.UNSUPPORTED_LANGUAGE: {
            return <FinanceChatUnsupportedLanguageRow />;
        }
        case FinanceChatMessageKindEnum.ERROR: {
            return <FinanceChatErrorRow failure={item.failure} />;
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
