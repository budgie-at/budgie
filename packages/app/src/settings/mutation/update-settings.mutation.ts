import { Db, SettingsCreateEntityInterface, SettingsRepository } from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import { FinanceChatModelRecommendationService } from '../../finance-chat/service/finance-chat-model-recommendation.service';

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

export const enableAiChatMutation = Db.transaction(
    Effect.gen(function* () {
        const repository = yield* SettingsRepository;
        const recommendationService = yield* FinanceChatModelRecommendationService;
        const settings = yield* repository.getSettings();

        if (!settings.isAiChatEnabled) {
            yield* repository.update({ financeChatModel: yield* recommendationService.recommend });
        }

        return yield* updateAiFeatureMutation('isAiChatEnabled', true);
    })
);
