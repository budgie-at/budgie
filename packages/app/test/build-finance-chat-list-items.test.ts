import { FinanceChatToolEnum } from '@budgie/ai';
import { describe, expect, it } from 'vitest';

import { FinanceChatMessageKindEnum } from '../src/finance-chat/enum/finance-chat-message-kind.enum';
import { FinanceChatPhaseEnum } from '../src/finance-chat/enum/finance-chat-phase.enum';
import { buildFinanceChatListItems } from '../src/finance-chat/utils/build-finance-chat-list-items.util';

import type { FinanceChatMessage } from '../src/finance-chat/type/finance-chat-message.type';

const USER_MESSAGE: FinanceChatMessage = { kind: FinanceChatMessageKindEnum.USER, id: 'm1', text: 'Hi' };

describe('buildFinanceChatListItems', () => {
    it('returns only the finished messages while idle', () => {
        expect(buildFinanceChatListItems([USER_MESSAGE], FinanceChatPhaseEnum.IDLE, null)).toEqual([USER_MESSAGE]);
    });

    it('appends the streaming row while answering without a running tool', () => {
        expect(buildFinanceChatListItems([USER_MESSAGE], FinanceChatPhaseEnum.ANSWERING, null)).toEqual([
            USER_MESSAGE,
            { kind: FinanceChatMessageKindEnum.STREAMING, id: 'finance-chat-live-streaming' }
        ]);
    });

    it('appends the tool progress row while a tool runs', () => {
        expect(buildFinanceChatListItems([USER_MESSAGE], FinanceChatPhaseEnum.ANSWERING, FinanceChatToolEnum.BUDGET_STATUS)).toEqual([
            USER_MESSAGE,
            { kind: FinanceChatMessageKindEnum.TOOL_PROGRESS, id: 'finance-chat-live-tool', tool: FinanceChatToolEnum.BUDGET_STATUS }
        ]);
    });
});
