import { AiLanguageModelEnum, DEFAULT_LIGHT_PALETTE, ThemePresetEnum } from '@budgie/contracts';
import { FinanceChatFailureEnum, FinanceChatMessageKindEnum } from '@budgie/finance-chat';
import { describe, expect, it, vi } from 'vitest';

import { ASSISTANT_CHAT_ACTOR, USER_CHAT_ACTOR } from '../src/finance-chat/constant/finance-chat-actor.constant';
import { FINANCE_CHAT_SUGGESTIONS } from '../src/finance-chat/constant/finance-chat-text.constant';
import { FinanceChatQuickReplyEnum } from '../src/finance-chat/enum/finance-chat-quick-reply.enum';
import { FinanceChatSelector } from '../src/finance-chat/selector/finance-chat.selector';
import { mapFinanceChatMessagesToGifted } from '../src/finance-chat/utils/map-finance-chat-messages-to-gifted.util';

import type { FinanceGiftedContextInterface } from '../src/finance-chat/interface/finance-gifted-context.interface';
import type { FinanceChatMessage } from '@budgie/finance-chat';

vi.mock('@lingui/core/macro', () => ({
    msg: (strings: TemplateStringsArray, ...values: readonly string[]) => ({
        message: strings.reduce((result, part, index) => `${result}${part}${values[index] ?? ''}`, '')
    })
}));

const context: FinanceGiftedContextInterface = {
    translate: descriptor => descriptor.message ?? '',
    model: AiLanguageModelEnum.APPLE_FOUNDATION,
    isModelUsable: () => true,
    isReady: true,
    isAnswering: false
};

describe('mapFinanceChatMessagesToGifted', () => {
    it('maps messages newest-first with stable _id, createdAt 0, actor, text, selector and flags', () => {
        const messages: readonly FinanceChatMessage[] = [
            { kind: FinanceChatMessageKindEnum.USER, id: 'm1', text: 'How much did I spend?' },
            { kind: FinanceChatMessageKindEnum.ASSISTANT, id: 'm2', text: '$42.00', sources: [], isPartial: false },
            { kind: FinanceChatMessageKindEnum.MODEL_SWITCH, id: 'm3', model: AiLanguageModelEnum.QWEN_1_7B }
        ];

        const result = mapFinanceChatMessagesToGifted(messages, context);

        expect(result.map(item => item._id)).toEqual(['m3', 'm2', 'm1']);
        expect(result[2]).toEqual({
            _id: 'm1',
            text: 'How much did I spend?',
            createdAt: 0,
            user: USER_CHAT_ACTOR,
            testID: FinanceChatSelector.UserRow,
            sources: [],
            isAmountText: false,
            isStreaming: false,
            isPartial: false
        });
        expect(result[1]).toMatchObject({ text: '$42.00', user: ASSISTANT_CHAT_ACTOR, testID: FinanceChatSelector.AssistantRow });
        expect(result[0]).toMatchObject({ text: 'Now using Budgie Lite', system: true, isAmountText: false });
    });

    it('returns an empty array for empty input', () => {
        expect(mapFinanceChatMessagesToGifted([], context)).toEqual([]);
    });

    it('puts a streaming message first while answering', () => {
        const messages: readonly FinanceChatMessage[] = [{ kind: FinanceChatMessageKindEnum.USER, id: 'm1', text: 'Hi' }];

        const result = mapFinanceChatMessagesToGifted(messages, { ...context, isAnswering: true });

        expect(result.map(item => item._id)).toEqual(['finance-chat-streaming', 'm1']);
        expect(result[0]).toMatchObject({ isStreaming: true, testID: FinanceChatSelector.StreamingRow, text: 'Thinking…' });
    });

    it('offers retry and switch replies for the model that timed out, retry only once ready, switch only to a usable model', () => {
        const timeout = {
            kind: FinanceChatMessageKindEnum.ERROR,
            id: 'e1',
            failure: FinanceChatFailureEnum.TIMEOUT,
            question: 'Q',
            model: AiLanguageModelEnum.APPLE_FOUNDATION
        } as const;
        const messages: readonly FinanceChatMessage[] = [timeout];

        const usable = mapFinanceChatMessagesToGifted(messages, context);
        const unusable = mapFinanceChatMessagesToGifted(messages, { ...context, isModelUsable: () => false });

        expect(usable[0]?.quickReplies?.values.map(reply => reply.value)).toEqual([
            FinanceChatQuickReplyEnum.RETRY,
            FinanceChatQuickReplyEnum.SWITCH_TO_QWEN_1_7B
        ]);
        expect(unusable[0]?.quickReplies?.values.map(reply => reply.value)).toEqual([FinanceChatQuickReplyEnum.RETRY]);
        expect(
            mapFinanceChatMessagesToGifted(messages, { ...context, isReady: false })[0]?.quickReplies?.values.map(reply => reply.value)
        ).toEqual([FinanceChatQuickReplyEnum.SWITCH_TO_QWEN_1_7B]);

        expect(
            mapFinanceChatMessagesToGifted(messages, { ...context, model: AiLanguageModelEnum.QWEN_1_7B })[0]?.quickReplies?.values.map(
                reply => reply.value
            )
        ).toEqual([FinanceChatQuickReplyEnum.RETRY]);

        const lite = mapFinanceChatMessagesToGifted([{ ...timeout, model: AiLanguageModelEnum.QWEN_1_7B }], {
            ...context,
            model: AiLanguageModelEnum.QWEN_1_7B
        });
        const liteReplies = lite[0]?.quickReplies?.values.map(reply => reply.value) ?? [];

        expect(liteReplies.slice(0, 2)).toEqual([FinanceChatQuickReplyEnum.RETRY, FinanceChatQuickReplyEnum.SWITCH_TO_APPLE_FOUNDATION]);
        expect(liteReplies.slice(2)).toEqual(
            FINANCE_CHAT_SUGGESTIONS.slice(0, liteReplies.length - 2).map(descriptor => descriptor.message)
        );
        expect(liteReplies.length).toBeGreaterThan(2);
        expect(lite[0]?.text).not.toBe(usable[0]?.text);
    });

    it('offers a switch to Budgie Lite after an unsupported language on Apple and a retry once Lite is selected and ready', () => {
        const messages: readonly FinanceChatMessage[] = [
            { kind: FinanceChatMessageKindEnum.UNSUPPORTED_LANGUAGE, id: 'u1', question: 'Q' }
        ];
        const lite = { ...context, model: AiLanguageModelEnum.QWEN_1_7B };

        expect(mapFinanceChatMessagesToGifted(messages, context)[0]?.quickReplies?.values.map(reply => reply.value)).toEqual([
            FinanceChatQuickReplyEnum.SWITCH_TO_QWEN_1_7B
        ]);
        expect(mapFinanceChatMessagesToGifted(messages, lite)[0]?.quickReplies?.values.map(reply => reply.value)).toEqual([
            FinanceChatQuickReplyEnum.RETRY
        ]);
        expect(mapFinanceChatMessagesToGifted(messages, { ...lite, isReady: false })[0]?.quickReplies).toBeUndefined();
    });

    it('offers only a new chat when the context is exceeded and only suggestions for a guardrail', () => {
        const messages: readonly FinanceChatMessage[] = [
            {
                kind: FinanceChatMessageKindEnum.ERROR,
                id: 'e1',
                failure: FinanceChatFailureEnum.CONTEXT_EXCEEDED,
                question: 'Q',
                model: AiLanguageModelEnum.APPLE_FOUNDATION
            },
            {
                kind: FinanceChatMessageKindEnum.ERROR,
                id: 'e2',
                failure: FinanceChatFailureEnum.GUARDRAIL,
                question: 'Q',
                model: AiLanguageModelEnum.APPLE_FOUNDATION
            }
        ];

        const [guardrail, exceeded] = mapFinanceChatMessagesToGifted(messages, context);

        expect(exceeded.quickReplies?.values.map(reply => reply.value)).toEqual([FinanceChatQuickReplyEnum.NEW_CHAT]);
        expect(guardrail.quickReplies?.values.length).toBe(3);
        expect(guardrail.quickReplies?.values.every(reply => reply.title === reply.value)).toBe(true);
    });

    it('skips already asked suggestions and hides them while the chat is not ready', () => {
        const messages: readonly FinanceChatMessage[] = [
            { kind: FinanceChatMessageKindEnum.USER, id: 'm1', text: 'What did I spend the most on this month?' },
            { kind: FinanceChatMessageKindEnum.FALLBACK, id: 'f1' }
        ];

        const ready = mapFinanceChatMessagesToGifted(messages, context);
        const notReady = mapFinanceChatMessagesToGifted(messages, { ...context, isReady: false });

        expect(ready[0]?.quickReplies?.values.map(reply => reply.value)).not.toContain('What did I spend the most on this month?');
        expect(notReady[0]?.quickReplies).toBeUndefined();
    });

    it('offers an Undo reply on an answer that changed the theme and none on a plain answer', () => {
        const themeUndo = {
            previousSelection: { presetKey: ThemePresetEnum.DEFAULT_LIGHT },
            previousPalette: DEFAULT_LIGHT_PALETTE,
            createdCustomThemeIds: [5],
            appliedSelection: { customThemeId: 5 },
            appliedPalette: DEFAULT_LIGHT_PALETTE
        };
        const messages: readonly FinanceChatMessage[] = [
            { kind: FinanceChatMessageKindEnum.USER, id: 'm1', text: 'Make it teal' },
            { kind: FinanceChatMessageKindEnum.ASSISTANT, id: 'm2', text: 'Done.', sources: [], isPartial: false, themeUndo }
        ];
        const [changed] = mapFinanceChatMessagesToGifted(messages, context);
        const [plain] = mapFinanceChatMessagesToGifted(
            [{ kind: FinanceChatMessageKindEnum.ASSISTANT, id: 'm3', text: '$42.00', sources: [], isPartial: false }],
            context
        );

        expect(changed.quickReplies?.values).toEqual([{ title: 'Undo theme change', value: FinanceChatQuickReplyEnum.UNDO_THEME }]);
        expect(plain.quickReplies).toBeUndefined();
    });
});
