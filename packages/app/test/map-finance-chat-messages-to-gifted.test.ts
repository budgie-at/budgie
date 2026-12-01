import { AiLanguageModelEnum } from '@budgie/contracts';
import { FinanceChatFailureEnum, FinanceChatMessageKindEnum } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';

import { ASSISTANT_CHAT_ACTOR, USER_CHAT_ACTOR } from '../src/finance-chat/constant/finance-chat-actor.constant';
import { mapFinanceChatMessagesToGifted } from '../src/finance-chat/utils/map-finance-chat-messages-to-gifted.util';

import type { FinanceChatMessage } from '@budgie/finance-chat';

describe('mapFinanceChatMessagesToGifted', () => {
    it('maps messages newest-first with stable _id, createdAt 0, actor, text, and financeMessage payload', () => {
        const messages: readonly FinanceChatMessage[] = [
            { kind: FinanceChatMessageKindEnum.USER, id: 'm1', text: 'How much did I spend?' },
            { kind: FinanceChatMessageKindEnum.ASSISTANT, id: 'm2', text: '$42.00', sources: [] },
            { kind: FinanceChatMessageKindEnum.MODEL_SWITCH, id: 'm3', model: AiLanguageModelEnum.QWEN_1_7B },
            { kind: FinanceChatMessageKindEnum.ERROR, id: 'm4', failure: FinanceChatFailureEnum.TIMEOUT, question: 'How much?' }
        ];

        const result = mapFinanceChatMessagesToGifted(messages);

        expect(result.map(item => item._id)).toEqual(['m4', 'm3', 'm2', 'm1']);
        expect(result[3]).toEqual({
            _id: 'm1',
            text: 'How much did I spend?',
            createdAt: 0,
            user: USER_CHAT_ACTOR,
            financeMessage: messages[0]
        });
        expect(result[2]).toEqual({
            _id: 'm2',
            text: '$42.00',
            createdAt: 0,
            user: ASSISTANT_CHAT_ACTOR,
            financeMessage: messages[1]
        });
        expect(result[0]?.text).toBe('');
        expect(result[0]?.user).toBe(ASSISTANT_CHAT_ACTOR);
    });

    it('returns an empty mutable array for empty input', () => {
        expect(mapFinanceChatMessagesToGifted([])).toEqual([]);
    });
});
