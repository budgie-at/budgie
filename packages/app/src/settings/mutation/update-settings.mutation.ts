import { AiLanguageModelEnum, Db, SettingsCreateEntityInterface, SettingsRepository } from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import type { AiFeatureToggleKey } from '../../ai/type/ai-feature-toggle-key.type';

export const updateSettingsMutation = (input: Partial<SettingsCreateEntityInterface>) =>
    Db.transaction(Effect.flatMap(SettingsRepository, settingsRepository => settingsRepository.update(input)));

export const updateAiFeatureMutation = (settingKey: AiFeatureToggleKey, enabled: boolean) =>
    Db.transaction(
        Effect.gen(function* () {
            const repository = yield* SettingsRepository;
            const settings = yield* repository.getSettings();
            const features = {
                isAiVoiceInputEnabled: settings.isAiVoiceInputEnabled,
                isAiSuggestionsEnabled: settings.isAiSuggestionsEnabled,
                isAiTranslationsEnabled: settings.isAiTranslationsEnabled,
                isAiChatEnabled: settings.isAiChatEnabled,
                [settingKey]: enabled
            };

            return yield* repository.update({ [settingKey]: enabled, isAiEnabled: Object.values(features).some(Boolean) });
        })
    );

export const enableAiChatMutation = (model: AiLanguageModelEnum) =>
    Db.transaction(
        Effect.gen(function* () {
            const repository = yield* SettingsRepository;
            const settings = yield* repository.getSettings();
            const isModelShared = settings.isAiVoiceInputEnabled || settings.isAiTranslationsEnabled;

            if (!settings.isAiChatEnabled && !isModelShared) {
                yield* repository.update({ aiLanguageModel: model });
            }

            return yield* updateAiFeatureMutation('isAiChatEnabled', true);
        })
    );
