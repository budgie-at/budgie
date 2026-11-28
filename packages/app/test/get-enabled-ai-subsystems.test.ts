import { FinanceChatModelEnum } from '@budgie/contracts';
import { describe, expect, it } from 'vitest';

import { AiSubsystemNameEnum } from '../src/ai/enum/ai-subsystem-name.enum';
import { getEnabledAiSubsystems } from '../src/ai/utils/get-enabled-ai-subsystems.util';

import type { AiFeatureSettingsInterface } from '../src/ai/interface/ai-feature-settings.interface';

const ALL_OFF: AiFeatureSettingsInterface = {
    isAiVoiceInputEnabled: false,
    isAiSuggestionsEnabled: false,
    isAiTranslationsEnabled: false,
    isAiChatEnabled: false,
    financeChatModel: FinanceChatModelEnum.QWEN_1_7B
};

describe('getEnabledAiSubsystems', () => {
    it('enables nothing while chat is off, whichever model is chosen', () => {
        expect(getEnabledAiSubsystems(ALL_OFF)).toEqual(new Set());
        expect(getEnabledAiSubsystems({ ...ALL_OFF, financeChatModel: FinanceChatModelEnum.APPLE_FOUNDATION })).toEqual(new Set());
    });

    it('requires the chat model for chat with Qwen and nothing else', () => {
        expect(getEnabledAiSubsystems({ ...ALL_OFF, isAiChatEnabled: true })).toEqual(new Set([AiSubsystemNameEnum.CHAT]));
    });

    it('requires no download for chat with Apple Foundation Models', () => {
        expect(
            getEnabledAiSubsystems({ ...ALL_OFF, isAiChatEnabled: true, financeChatModel: FinanceChatModelEnum.APPLE_FOUNDATION })
        ).toEqual(new Set());
    });

    it('keeps voice input enabling every subsystem and suggestions enabling embeddings', () => {
        expect(getEnabledAiSubsystems({ ...ALL_OFF, isAiVoiceInputEnabled: true })).toEqual(new Set(Object.values(AiSubsystemNameEnum)));
        expect(getEnabledAiSubsystems({ ...ALL_OFF, isAiSuggestionsEnabled: true })).toEqual(new Set([AiSubsystemNameEnum.EMBEDDING]));
    });

    it('does not add embeddings for chat', () => {
        expect(getEnabledAiSubsystems({ ...ALL_OFF, isAiChatEnabled: true, isAiTranslationsEnabled: true })).toEqual(
            new Set([AiSubsystemNameEnum.CHAT])
        );
    });
});
