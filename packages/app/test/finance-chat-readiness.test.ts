import { AiLanguageModelEnum } from '@budgie/contracts';
import { ChatModelUnavailableReasonEnum } from '@budgie/finance-chat';
import { describe, expect, it } from 'vitest';

import { AiModelDownloadStatusEnum } from '../src/ai/enum/ai-model-download-status.enum';
import { AiSubsystemStatusEnum } from '../src/ai/enum/ai-subsystem-status.enum';
import { FinanceChatChoiceReasonEnum } from '../src/finance-chat/enum/finance-chat-choice-reason.enum';
import { FinanceChatReadinessEnum } from '../src/finance-chat/enum/finance-chat-readiness.enum';
import { getFinanceChatChoiceReason } from '../src/finance-chat/utils/get-finance-chat-choice-reason.util';
import { getFinanceChatReadiness } from '../src/finance-chat/utils/get-finance-chat-readiness.util';
import { isFinanceChatModelUsable } from '../src/finance-chat/utils/is-finance-chat-model-usable.util';

import type { FinanceChatAppleAvailabilityInterface } from '../src/finance-chat/interface/finance-chat-apple-availability.interface';
import type { FinanceChatReadinessInputInterface } from '../src/finance-chat/interface/finance-chat-readiness-input.interface';

const UNAVAILABLE: FinanceChatAppleAvailabilityInterface = {
    isAvailable: false,
    isLanguageSupported: false,
    reason: ChatModelUnavailableReasonEnum.PLATFORM
};
const AVAILABLE: FinanceChatAppleAvailabilityInterface = { isAvailable: true, isLanguageSupported: true, reason: null };
const LANGUAGE_UNSUPPORTED: FinanceChatAppleAvailabilityInterface = { isAvailable: true, isLanguageSupported: false, reason: null };

const READY_QWEN: FinanceChatReadinessInputInterface = {
    isAiChatEnabled: true,
    model: AiLanguageModelEnum.QWEN_1_7B,
    chatStatus: AiSubsystemStatusEnum.READY,
    downloadStatus: AiModelDownloadStatusEnum.READY,
    appleAvailability: UNAVAILABLE
};

describe('getFinanceChatReadiness', () => {
    it.each([
        ['chat is off', { ...READY_QWEN, isAiChatEnabled: false }, FinanceChatReadinessEnum.CHAT_DISABLED],
        [
            'chat is off with Apple selected',
            { ...READY_QWEN, isAiChatEnabled: false, model: AiLanguageModelEnum.APPLE_FOUNDATION, appleAvailability: AVAILABLE },
            FinanceChatReadinessEnum.CHAT_DISABLED
        ],
        ['Qwen is loaded', READY_QWEN, FinanceChatReadinessEnum.READY],
        ['Qwen failed to start', { ...READY_QWEN, chatStatus: AiSubsystemStatusEnum.ERROR }, FinanceChatReadinessEnum.MODEL_ERROR],
        [
            'Qwen is not downloaded',
            { ...READY_QWEN, chatStatus: AiSubsystemStatusEnum.IDLE, downloadStatus: AiModelDownloadStatusEnum.NOT_STARTED },
            FinanceChatReadinessEnum.MODEL_NOT_DOWNLOADED
        ],
        [
            'the download needs space',
            { ...READY_QWEN, chatStatus: AiSubsystemStatusEnum.IDLE, downloadStatus: AiModelDownloadStatusEnum.NEEDS_SPACE },
            FinanceChatReadinessEnum.MODEL_NOT_DOWNLOADED
        ],
        [
            'Qwen is downloading',
            { ...READY_QWEN, chatStatus: AiSubsystemStatusEnum.IDLE, downloadStatus: AiModelDownloadStatusEnum.DOWNLOADING },
            FinanceChatReadinessEnum.MODEL_DOWNLOADING
        ],
        [
            'the download waits for Wi-Fi',
            { ...READY_QWEN, chatStatus: AiSubsystemStatusEnum.IDLE, downloadStatus: AiModelDownloadStatusEnum.WAITING_FOR_WIFI },
            FinanceChatReadinessEnum.MODEL_DOWNLOADING
        ],
        [
            'the download is done and the model is starting',
            { ...READY_QWEN, chatStatus: AiSubsystemStatusEnum.INITIALIZING },
            FinanceChatReadinessEnum.MODEL_LOADING
        ],
        [
            'Apple is available',
            { ...READY_QWEN, model: AiLanguageModelEnum.APPLE_FOUNDATION, appleAvailability: AVAILABLE },
            FinanceChatReadinessEnum.READY
        ],
        [
            'Apple is unavailable',
            { ...READY_QWEN, model: AiLanguageModelEnum.APPLE_FOUNDATION },
            FinanceChatReadinessEnum.APPLE_UNAVAILABLE
        ],
        [
            'Apple does not support the language',
            { ...READY_QWEN, model: AiLanguageModelEnum.APPLE_FOUNDATION, appleAvailability: LANGUAGE_UNSUPPORTED },
            FinanceChatReadinessEnum.APPLE_UNAVAILABLE
        ]
    ])('returns the footer state when %s', (_name, input, expected) => {
        expect(getFinanceChatReadiness(input)).toBe(expected);
    });
});

describe('isFinanceChatModelUsable', () => {
    it('treats Qwen as always usable and Apple only when available in the app language', () => {
        expect(isFinanceChatModelUsable(AiLanguageModelEnum.QWEN_1_7B, UNAVAILABLE)).toBe(true);
        expect(isFinanceChatModelUsable(AiLanguageModelEnum.APPLE_FOUNDATION, AVAILABLE)).toBe(true);
        expect(isFinanceChatModelUsable(AiLanguageModelEnum.APPLE_FOUNDATION, UNAVAILABLE)).toBe(false);
        expect(isFinanceChatModelUsable(AiLanguageModelEnum.APPLE_FOUNDATION, LANGUAGE_UNSUPPORTED)).toBe(false);
    });
});

describe('getFinanceChatChoiceReason', () => {
    it('explains why the selected model is in use', () => {
        expect(getFinanceChatChoiceReason(AiLanguageModelEnum.APPLE_FOUNDATION, AVAILABLE)).toBeNull();
        expect(getFinanceChatChoiceReason(AiLanguageModelEnum.QWEN_1_7B, UNAVAILABLE)).toBeNull();
        expect(
            getFinanceChatChoiceReason(AiLanguageModelEnum.QWEN_1_7B, {
                ...UNAVAILABLE,
                reason: ChatModelUnavailableReasonEnum.DEVICE_NOT_ELIGIBLE
            })
        ).toBe(FinanceChatChoiceReasonEnum.LITE_APPLE_UNAVAILABLE);
        expect(getFinanceChatChoiceReason(AiLanguageModelEnum.QWEN_1_7B, LANGUAGE_UNSUPPORTED)).toBe(
            FinanceChatChoiceReasonEnum.LITE_LANGUAGE_UNSUPPORTED
        );
        expect(getFinanceChatChoiceReason(AiLanguageModelEnum.QWEN_1_7B, AVAILABLE)).toBe(FinanceChatChoiceReasonEnum.LITE_SELECTED);
    });
});
