import { describe, expect, it } from 'bun:test';

import { AiLanguageModelEnum } from '@budgie/contracts';

import { AI_MODEL_FILES } from '../src/ai/constant/ai-model-files.constant';
import { AiSubsystemNameEnum } from '../src/ai/enum/ai-subsystem-name.enum';
import { getEnabledAiSubsystems } from '../src/ai/utils/get-enabled-ai-subsystems.util';
import { getOnboardingAiSettings } from '../src/onboarding/utils/get-onboarding-ai-settings.util';

const bytesFor = (model: AiLanguageModelEnum) =>
    [...getEnabledAiSubsystems(getOnboardingAiSettings(model))].reduce((sum, name) => sum + AI_MODEL_FILES[name].estimatedBytes, 0);

describe('getOnboardingAiSettings', () => {
    it('turns every AI feature on and stores the chosen model', () => {
        expect(getOnboardingAiSettings(AiLanguageModelEnum.APPLE_FOUNDATION)).toEqual({
            isAiEnabled: true,
            isAiVoiceInputEnabled: true,
            isAiSuggestionsEnabled: true,
            isAiTranslationsEnabled: true,
            isAiChatEnabled: true,
            aiLanguageModel: AiLanguageModelEnum.APPLE_FOUNDATION
        });
    });

    it('downloads no language model on Apple Intelligence', () => {
        expect(getEnabledAiSubsystems(getOnboardingAiSettings(AiLanguageModelEnum.APPLE_FOUNDATION))).toEqual(
            new Set([AiSubsystemNameEnum.EMBEDDING, AiSubsystemNameEnum.STT])
        );
    });

    it('adds the chat model download on Budgie Lite', () => {
        expect(bytesFor(AiLanguageModelEnum.QWEN_1_7B) - bytesFor(AiLanguageModelEnum.APPLE_FOUNDATION)).toBe(
            AI_MODEL_FILES[AiSubsystemNameEnum.CHAT].estimatedBytes
        );
    });
});
