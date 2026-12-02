import { enableAiChatMutation } from '@app/settings/mutation/update-settings.mutation';
import { Db, AiLanguageModelEnum, SettingsRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { testDb } from '../../harness/scenario/test-db';

const expectModelAfterEnabling = (initial: Parameters<SettingsRepository['Service']['update']>[0], expectedModel: AiLanguageModelEnum) =>
    Effect.gen(function* () {
        const repository = yield* SettingsRepository;

        yield* repository.update({ isAiEnabled: true, isAiChatEnabled: false, aiLanguageModel: AiLanguageModelEnum.QWEN_1_7B, ...initial });
        yield* enableAiChatMutation(AiLanguageModelEnum.APPLE_FOUNDATION);

        expect(yield* repository.getSettings()).toMatchObject({ isAiChatEnabled: true, aiLanguageModel: expectedModel });
    }).pipe(Effect.provide(SettingsRepository.layer), Effect.provideService(Db, testDb));

describe('enableAiChatMutation', () => {
    it.effect('applies the shown model when chat is enabled for the first time', () =>
        expectModelAfterEnabling({ isAiEnabled: false }, AiLanguageModelEnum.APPLE_FOUNDATION)
    );

    it.effect('keeps the chosen model when chat is already enabled', () =>
        expectModelAfterEnabling({ isAiChatEnabled: true }, AiLanguageModelEnum.QWEN_1_7B)
    );

    it.effect('keeps the shared model when voice input already uses it', () =>
        expectModelAfterEnabling({ isAiVoiceInputEnabled: true }, AiLanguageModelEnum.QWEN_1_7B)
    );

    it.effect('keeps the shared model when translations already use it', () =>
        expectModelAfterEnabling({ isAiTranslationsEnabled: true }, AiLanguageModelEnum.QWEN_1_7B)
    );
});
