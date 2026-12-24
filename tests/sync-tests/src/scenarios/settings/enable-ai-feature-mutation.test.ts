import { enableAiFeatureMutation } from '@app/settings/mutation/update-settings.mutation';
import { Db, AiLanguageModelEnum, SettingsRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { testDb } from '../../harness/scenario/test-db';

import type { AiFeatureToggleKey } from '@app/ai/type/ai-feature-toggle-key.type';

const expectModelAfterEnabling = (
    settingKey: AiFeatureToggleKey,
    initial: Parameters<SettingsRepository['Service']['update']>[0],
    expectedModel: AiLanguageModelEnum
) =>
    Effect.gen(function* () {
        const repository = yield* SettingsRepository;

        yield* repository.update({
            isAiEnabled: true,
            isAiChatEnabled: false,
            isAiVoiceInputEnabled: false,
            isAiTranslationsEnabled: false,
            aiLanguageModel: AiLanguageModelEnum.QWEN_1_7B,
            ...initial
        });
        yield* enableAiFeatureMutation(settingKey, AiLanguageModelEnum.APPLE_FOUNDATION);

        expect(yield* repository.getSettings()).toMatchObject({ [settingKey]: true, aiLanguageModel: expectedModel });
    }).pipe(Effect.provide(SettingsRepository.layer), Effect.provideService(Db, testDb));

describe('enableAiFeatureMutation', () => {
    it.effect('applies the shown model when chat is enabled for the first time', () =>
        expectModelAfterEnabling('isAiChatEnabled', { isAiEnabled: false }, AiLanguageModelEnum.APPLE_FOUNDATION)
    );

    it.effect('applies the shown model when voice input is enabled for the first time', () =>
        expectModelAfterEnabling('isAiVoiceInputEnabled', { isAiEnabled: false }, AiLanguageModelEnum.APPLE_FOUNDATION)
    );

    it.effect('applies the shown model when translations are enabled for the first time', () =>
        expectModelAfterEnabling('isAiTranslationsEnabled', { isAiEnabled: false }, AiLanguageModelEnum.APPLE_FOUNDATION)
    );

    it.effect('keeps the chosen model when chat is already enabled', () =>
        expectModelAfterEnabling('isAiChatEnabled', { isAiChatEnabled: true }, AiLanguageModelEnum.QWEN_1_7B)
    );

    it.effect('keeps the shared model when voice input already uses it', () =>
        expectModelAfterEnabling('isAiChatEnabled', { isAiVoiceInputEnabled: true }, AiLanguageModelEnum.QWEN_1_7B)
    );

    it.effect('keeps the shared model when chat already uses it', () =>
        expectModelAfterEnabling('isAiTranslationsEnabled', { isAiChatEnabled: true }, AiLanguageModelEnum.QWEN_1_7B)
    );

    it.effect('keeps the shared model when translations already use it', () =>
        expectModelAfterEnabling('isAiVoiceInputEnabled', { isAiTranslationsEnabled: true }, AiLanguageModelEnum.QWEN_1_7B)
    );
});
