import { describe, expect, it } from 'bun:test';

import { AiLanguageModelEnum } from '@budgie/contracts';

import { AiSubsystemNameEnum } from '../src/ai/enum/ai-subsystem-name.enum';
import { getEnabledAiSubsystems } from '../src/ai/utils/get-enabled-ai-subsystems.util';

import type { AiFeatureSettingsInterface } from '../src/ai/interface/ai-feature-settings.interface';

const ALL_OFF: AiFeatureSettingsInterface = {
    isAiVoiceInputEnabled: false,
    isAiSuggestionsEnabled: false,
    isAiTranslationsEnabled: false,
    isAiChatEnabled: false,
    aiLanguageModel: AiLanguageModelEnum.QWEN_1_7B
};

describe('getEnabledAiSubsystems', () => {
    it('enables nothing while chat is off, whichever model is chosen', () => {
        expect(getEnabledAiSubsystems(ALL_OFF)).toEqual(new Set());
        expect(getEnabledAiSubsystems({ ...ALL_OFF, aiLanguageModel: AiLanguageModelEnum.APPLE_FOUNDATION })).toEqual(new Set());
    });

    it('requires the chat model for chat with Qwen and nothing else', () => {
        expect(getEnabledAiSubsystems({ ...ALL_OFF, isAiChatEnabled: true })).toEqual(new Set([AiSubsystemNameEnum.CHAT]));
    });

    it('requires no download for chat with Apple Foundation Models', () => {
        expect(
            getEnabledAiSubsystems({ ...ALL_OFF, isAiChatEnabled: true, aiLanguageModel: AiLanguageModelEnum.APPLE_FOUNDATION })
        ).toEqual(new Set());
    });

    it('enables every subsystem for voice input with Qwen and no chat model with Apple', () => {
        expect(getEnabledAiSubsystems({ ...ALL_OFF, isAiVoiceInputEnabled: true })).toEqual(new Set(Object.values(AiSubsystemNameEnum)));
        expect(
            getEnabledAiSubsystems({ ...ALL_OFF, isAiVoiceInputEnabled: true, aiLanguageModel: AiLanguageModelEnum.APPLE_FOUNDATION })
        ).toEqual(new Set([AiSubsystemNameEnum.EMBEDDING, AiSubsystemNameEnum.STT]));
    });

    it('enables the chat model for translations with Qwen and nothing with Apple', () => {
        expect(getEnabledAiSubsystems({ ...ALL_OFF, isAiTranslationsEnabled: true })).toEqual(new Set([AiSubsystemNameEnum.CHAT]));
        expect(
            getEnabledAiSubsystems({ ...ALL_OFF, isAiTranslationsEnabled: true, aiLanguageModel: AiLanguageModelEnum.APPLE_FOUNDATION })
        ).toEqual(new Set());
    });

    it('enables embeddings for suggestions with either model', () => {
        expect(getEnabledAiSubsystems({ ...ALL_OFF, isAiSuggestionsEnabled: true })).toEqual(new Set([AiSubsystemNameEnum.EMBEDDING]));
        expect(
            getEnabledAiSubsystems({ ...ALL_OFF, isAiSuggestionsEnabled: true, aiLanguageModel: AiLanguageModelEnum.APPLE_FOUNDATION })
        ).toEqual(new Set([AiSubsystemNameEnum.EMBEDDING]));
    });

    it('does not add embeddings for chat', () => {
        expect(getEnabledAiSubsystems({ ...ALL_OFF, isAiChatEnabled: true, isAiTranslationsEnabled: true })).toEqual(
            new Set([AiSubsystemNameEnum.CHAT])
        );
    });
});
