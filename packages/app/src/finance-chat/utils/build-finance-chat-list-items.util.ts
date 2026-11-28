import { isDefined } from '@rnw-community/shared';

import { FinanceChatMessageKindEnum } from '../enum/finance-chat-message-kind.enum';
import { FinanceChatPhaseEnum } from '../enum/finance-chat-phase.enum';

import type { FinanceChatListItem } from '../type/finance-chat-list-item.type';
import type { FinanceChatMessage } from '../type/finance-chat-message.type';
import type { FinanceChatToolEnum } from '@budgie/ai';

export const buildFinanceChatListItems = (
    messages: readonly FinanceChatMessage[],
    phase: FinanceChatPhaseEnum,
    liveTool: FinanceChatToolEnum | null
): readonly FinanceChatListItem[] => {
    if (phase !== FinanceChatPhaseEnum.ANSWERING) {
        return messages;
    }

    if (isDefined(liveTool)) {
        return [...messages, { kind: FinanceChatMessageKindEnum.TOOL_PROGRESS, id: 'finance-chat-live-tool', tool: liveTool }];
    }

    return [...messages, { kind: FinanceChatMessageKindEnum.STREAMING, id: 'finance-chat-live-streaming' }];
};
