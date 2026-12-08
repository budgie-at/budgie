import { AiLanguageModelEnum } from '@budgie/contracts';
import { FinanceChatFailureEnum, FinanceChatMessageKindEnum } from '@budgie/finance-chat';

import { isNotEmptyArray } from '@rnw-community/shared';

import { AI_LANGUAGE_MODEL_NAME } from '../../ai/constant/ai-language-model-text.constant';
import { ASSISTANT_CHAT_ACTOR, USER_CHAT_ACTOR } from '../constant/finance-chat-actor.constant';
import {
    FINANCE_CHAT_FALLBACK_MESSAGE,
    FINANCE_CHAT_FAILURE_MESSAGE,
    FINANCE_CHAT_LITE_TIMEOUT_MESSAGE,
    FINANCE_CHAT_NEW_CHAT_LABEL,
    FINANCE_CHAT_RETRY_LABEL,
    FINANCE_CHAT_SUGGESTIONS,
    FINANCE_CHAT_SWITCH_TO_LITE_LABEL,
    FINANCE_CHAT_THINKING_MESSAGE,
    FINANCE_CHAT_UNSUPPORTED_LANGUAGE_MESSAGE,
    getFinanceChatModelSwitchMessage,
    getFinanceChatSwitchModelLabel
} from '../constant/finance-chat-text.constant';
import { FinanceChatQuickReplyEnum } from '../enum/finance-chat-quick-reply.enum';
import { FinanceChatSelector } from '../selector/finance-chat.selector';

import type { FinanceGiftedContextInterface } from '../interface/finance-gifted-context.interface';
import type { FinanceGiftedMessageInterface } from '../interface/finance-gifted-message.interface';
import type { FinanceChatMessage } from '@budgie/finance-chat';
import type { Reply } from 'react-native-gifted-chat';

const FINANCE_CHAT_STREAMING_MESSAGE_ID = 'finance-chat-streaming';

const MAX_FOLLOW_UP_SUGGESTIONS = 3;

const MODEL_FAILURES = new Set([FinanceChatFailureEnum.TIMEOUT, FinanceChatFailureEnum.MODEL_UNAVAILABLE, FinanceChatFailureEnum.UNKNOWN]);

const NOT_RETRYABLE_FAILURES = new Set([FinanceChatFailureEnum.GUARDRAIL, FinanceChatFailureEnum.CONTEXT_EXCEEDED]);

const SWITCH_REPLY_BY_MODEL: Record<AiLanguageModelEnum, FinanceChatQuickReplyEnum> = {
    [AiLanguageModelEnum.APPLE_FOUNDATION]: FinanceChatQuickReplyEnum.SWITCH_TO_APPLE_FOUNDATION,
    [AiLanguageModelEnum.QWEN_1_7B]: FinanceChatQuickReplyEnum.SWITCH_TO_QWEN_1_7B
};

const getSuggestionReplies = (messages: readonly FinanceChatMessage[], { translate, isReady }: FinanceGiftedContextInterface): Reply[] => {
    if (!isReady) {
        return [];
    }

    const askedQuestions = new Set(messages.flatMap(message => (message.kind === FinanceChatMessageKindEnum.USER ? [message.text] : [])));

    return FINANCE_CHAT_SUGGESTIONS.map(translate)
        .filter(question => !askedQuestions.has(question))
        .slice(0, MAX_FOLLOW_UP_SUGGESTIONS)
        .map(question => ({ title: question, value: question }));
};

const getErrorReplies = (
    failure: FinanceChatFailureEnum,
    messages: readonly FinanceChatMessage[],
    context: FinanceGiftedContextInterface
): Reply[] => {
    const { translate, model, isModelUsable } = context;

    if (failure === FinanceChatFailureEnum.GUARDRAIL) {
        return getSuggestionReplies(messages, context);
    }

    const otherModel =
        model === AiLanguageModelEnum.APPLE_FOUNDATION ? AiLanguageModelEnum.QWEN_1_7B : AiLanguageModelEnum.APPLE_FOUNDATION;
    const isLiteStopped = failure === FinanceChatFailureEnum.STOPPED && model === AiLanguageModelEnum.QWEN_1_7B;
    const canSwitch = (MODEL_FAILURES.has(failure) || isLiteStopped) && isModelUsable(otherModel);

    return [
        ...(NOT_RETRYABLE_FAILURES.has(failure)
            ? []
            : [{ title: translate(FINANCE_CHAT_RETRY_LABEL), value: FinanceChatQuickReplyEnum.RETRY }]),
        ...(canSwitch
            ? [
                  {
                      title: translate(getFinanceChatSwitchModelLabel(translate(AI_LANGUAGE_MODEL_NAME[otherModel]))),
                      value: SWITCH_REPLY_BY_MODEL[otherModel]
                  }
              ]
            : []),
        ...(failure === FinanceChatFailureEnum.CONTEXT_EXCEEDED
            ? [{ title: translate(FINANCE_CHAT_NEW_CHAT_LABEL), value: FinanceChatQuickReplyEnum.NEW_CHAT }]
            : []),
        ...(failure === FinanceChatFailureEnum.TIMEOUT && model === AiLanguageModelEnum.QWEN_1_7B
            ? getSuggestionReplies(messages, context)
            : [])
    ];
};

const toQuickReplies = (values: readonly Reply[]) =>
    isNotEmptyArray(values) ? { quickReplies: { type: 'radio' as const, values: [...values] } } : {};

const mapMessage = (
    financeMessage: FinanceChatMessage,
    messages: readonly FinanceChatMessage[],
    context: FinanceGiftedContextInterface
): FinanceGiftedMessageInterface => {
    const { translate, isModelUsable } = context;
    const base = {
        _id: financeMessage.id,
        createdAt: 0,
        user: ASSISTANT_CHAT_ACTOR,
        sources: [],
        isAmountText: false,
        isStreaming: false,
        isStatus: false
    };

    switch (financeMessage.kind) {
        case FinanceChatMessageKindEnum.USER: {
            return { ...base, text: financeMessage.text, user: USER_CHAT_ACTOR, testID: FinanceChatSelector.UserRow };
        }
        case FinanceChatMessageKindEnum.ASSISTANT: {
            return {
                ...base,
                text: financeMessage.text,
                testID: FinanceChatSelector.AssistantRow,
                sources: financeMessage.sources,
                isAmountText: true
            };
        }
        case FinanceChatMessageKindEnum.FALLBACK: {
            return {
                ...base,
                text: translate(FINANCE_CHAT_FALLBACK_MESSAGE),
                testID: FinanceChatSelector.FallbackRow,
                isStatus: true,
                ...toQuickReplies(getSuggestionReplies(messages, context))
            };
        }
        case FinanceChatMessageKindEnum.UNSUPPORTED_LANGUAGE: {
            const isLiteSelected = context.model === AiLanguageModelEnum.QWEN_1_7B;
            const reply = isLiteSelected
                ? { title: translate(FINANCE_CHAT_RETRY_LABEL), value: FinanceChatQuickReplyEnum.RETRY }
                : { title: translate(FINANCE_CHAT_SWITCH_TO_LITE_LABEL), value: FinanceChatQuickReplyEnum.SWITCH_TO_QWEN_1_7B };
            const canReply = isLiteSelected ? context.isReady : isModelUsable(AiLanguageModelEnum.QWEN_1_7B);

            return {
                ...base,
                text: translate(FINANCE_CHAT_UNSUPPORTED_LANGUAGE_MESSAGE),
                testID: FinanceChatSelector.UnsupportedLanguageRow,
                isStatus: true,
                ...toQuickReplies(canReply ? [reply] : [])
            };
        }
        case FinanceChatMessageKindEnum.ERROR: {
            return {
                ...base,
                text: translate(
                    financeMessage.failure === FinanceChatFailureEnum.TIMEOUT && context.model === AiLanguageModelEnum.QWEN_1_7B
                        ? FINANCE_CHAT_LITE_TIMEOUT_MESSAGE
                        : FINANCE_CHAT_FAILURE_MESSAGE[financeMessage.failure]
                ),
                testID: FinanceChatSelector.ErrorRow,
                isStatus: true,
                ...toQuickReplies(getErrorReplies(financeMessage.failure, messages, context))
            };
        }
        case FinanceChatMessageKindEnum.MODEL_SWITCH:
        default: {
            return {
                ...base,
                text: translate(getFinanceChatModelSwitchMessage(translate(AI_LANGUAGE_MODEL_NAME[financeMessage.model]))),
                testID: FinanceChatSelector.ModelSwitchRow,
                system: true
            };
        }
    }
};

export const mapFinanceChatMessagesToGifted = (
    messages: readonly FinanceChatMessage[],
    context: FinanceGiftedContextInterface
): FinanceGiftedMessageInterface[] => {
    const history = [...messages].reverse().map(financeMessage => mapMessage(financeMessage, messages, context));

    if (!context.isAnswering) {
        return history;
    }

    const streamingMessage: FinanceGiftedMessageInterface = {
        _id: FINANCE_CHAT_STREAMING_MESSAGE_ID,
        text: context.translate(FINANCE_CHAT_THINKING_MESSAGE),
        createdAt: 0,
        user: ASSISTANT_CHAT_ACTOR,
        testID: FinanceChatSelector.StreamingRow,
        sources: [],
        isAmountText: true,
        isStreaming: true,
        isStatus: false
    };

    return [streamingMessage, ...history];
};
