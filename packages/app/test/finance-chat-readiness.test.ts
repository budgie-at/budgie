import { describe, expect, it } from 'bun:test';

import { AiLanguageModelEnum, AiModelUnavailableReasonEnum } from '@budgie/contracts';

import { AiModelDownloadStatusEnum } from '../src/ai/enum/ai-model-download-status.enum';
import { AiSubsystemStatusEnum } from '../src/ai/enum/ai-subsystem-status.enum';
import { isAiLanguageModelUsable } from '../src/ai/utils/is-ai-language-model-usable.util';
import { FinanceChatReadinessEnum } from '../src/finance-chat/enum/finance-chat-readiness.enum';
import { getFinanceChatReadiness } from '../src/finance-chat/utils/get-finance-chat-readiness.util';
import { isFinanceChatModelUsable } from '../src/finance-chat/utils/is-finance-chat-model-usable.util';

import type { AppleIntelligenceAvailabilityInterface } from '../src/ai/interface/apple-intelligence-availability.interface';
import type { FinanceChatReadinessInputInterface } from '../src/finance-chat/interface/finance-chat-readiness-input.interface';

const UNAVAILABLE: AppleIntelligenceAvailabilityInterface = {
    isAvailable: false,
    isLanguageSupported: false,
    reason: AiModelUnavailableReasonEnum.PLATFORM
};
const AVAILABLE: AppleIntelligenceAvailabilityInterface = { isAvailable: true, isLanguageSupported: true, reason: null };
const LANGUAGE_UNSUPPORTED: AppleIntelligenceAvailabilityInterface = { isAvailable: true, isLanguageSupported: false, reason: null };

const READY_QWEN: FinanceChatReadinessInputInterface = {
    isAiChatEnabled: true,
    model: AiLanguageModelEnum.QWEN_1_7B,
    chatStatus: AiSubsystemStatusEnum.READY,
    downloadStatus: AiModelDownloadStatusEnum.READY,
    isChatModelDownloaded: true,
    isChatModelStartOverdue: false,
    appleAvailability: UNAVAILABLE
};
const QWEN_MISSING: FinanceChatReadinessInputInterface = {
    ...READY_QWEN,
    chatStatus: AiSubsystemStatusEnum.IDLE,
    isChatModelDownloaded: false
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
            'Qwen is suspended and will be resumed',
            { ...READY_QWEN, chatStatus: AiSubsystemStatusEnum.SUSPENDED },
            FinanceChatReadinessEnum.MODEL_LOADING
        ],
        [
            'Qwen is suspended and nothing started it in time',
            { ...READY_QWEN, chatStatus: AiSubsystemStatusEnum.SUSPENDED, isChatModelStartOverdue: true },
            FinanceChatReadinessEnum.MODEL_ERROR
        ],
        [
            'Qwen is not downloaded',
            { ...QWEN_MISSING, downloadStatus: AiModelDownloadStatusEnum.NOT_STARTED },
            FinanceChatReadinessEnum.MODEL_NOT_DOWNLOADED
        ],
        [
            'the download needs space',
            { ...QWEN_MISSING, downloadStatus: AiModelDownloadStatusEnum.NEEDS_SPACE },
            FinanceChatReadinessEnum.MODEL_NOT_DOWNLOADED
        ],
        [
            'Qwen is downloading',
            { ...QWEN_MISSING, downloadStatus: AiModelDownloadStatusEnum.DOWNLOADING },
            FinanceChatReadinessEnum.MODEL_DOWNLOADING
        ],
        [
            'the download waits for Wi-Fi',
            { ...QWEN_MISSING, downloadStatus: AiModelDownloadStatusEnum.WAITING_FOR_WIFI },
            FinanceChatReadinessEnum.MODEL_DOWNLOADING
        ],
        [
            'the download is done and the model is starting',
            { ...READY_QWEN, chatStatus: AiSubsystemStatusEnum.INITIALIZING },
            FinanceChatReadinessEnum.MODEL_LOADING
        ],
        [
            'Budgie Lite is on disk while another model still downloads',
            { ...READY_QWEN, chatStatus: AiSubsystemStatusEnum.IDLE, downloadStatus: AiModelDownloadStatusEnum.DOWNLOADING },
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
            'Apple does not support the app language but is still available for chat',
            { ...READY_QWEN, model: AiLanguageModelEnum.APPLE_FOUNDATION, appleAvailability: LANGUAGE_UNSUPPORTED },
            FinanceChatReadinessEnum.READY
        ]
    ])('returns the footer state when %s', (_name, input, expected) => {
        expect(getFinanceChatReadiness(input)).toBe(expected);
    });
});

describe('isAiLanguageModelUsable', () => {
    it('treats Qwen as always usable and Apple only when available in the app language', () => {
        expect(isAiLanguageModelUsable(AiLanguageModelEnum.QWEN_1_7B, UNAVAILABLE)).toBe(true);
        expect(isAiLanguageModelUsable(AiLanguageModelEnum.APPLE_FOUNDATION, AVAILABLE)).toBe(true);
        expect(isAiLanguageModelUsable(AiLanguageModelEnum.APPLE_FOUNDATION, UNAVAILABLE)).toBe(false);
        expect(isAiLanguageModelUsable(AiLanguageModelEnum.APPLE_FOUNDATION, LANGUAGE_UNSUPPORTED)).toBe(false);
    });
});

describe('isFinanceChatModelUsable', () => {
    it('treats Qwen as always usable and Apple as usable whenever Apple Intelligence is available', () => {
        expect(isFinanceChatModelUsable(AiLanguageModelEnum.QWEN_1_7B, UNAVAILABLE)).toBe(true);
        expect(isFinanceChatModelUsable(AiLanguageModelEnum.APPLE_FOUNDATION, AVAILABLE)).toBe(true);
        expect(isFinanceChatModelUsable(AiLanguageModelEnum.APPLE_FOUNDATION, LANGUAGE_UNSUPPORTED)).toBe(true);
        expect(isFinanceChatModelUsable(AiLanguageModelEnum.APPLE_FOUNDATION, UNAVAILABLE)).toBe(false);
    });
});
