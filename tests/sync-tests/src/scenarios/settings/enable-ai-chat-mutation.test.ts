import { FinanceChatModelRecommendationService } from '@app/finance-chat/service/finance-chat-model-recommendation.service';
import { enableAiChatMutation } from '@app/settings/mutation/update-settings.mutation';
import { Db, FinanceChatModelEnum, SettingsRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { testDb } from '../../harness/scenario/test-db';

const appleRecommended = Layer.mock(FinanceChatModelRecommendationService)({
    recommend: () => Effect.succeed(FinanceChatModelEnum.APPLE_FOUNDATION)
});

describe('enableAiChatMutation', () => {
    it.effect('applies the recommended model when chat is enabled for the first time', () =>
        Effect.gen(function* () {
            const repository = yield* SettingsRepository;

            yield* repository.update({ isAiEnabled: false, isAiChatEnabled: false, financeChatModel: FinanceChatModelEnum.QWEN_1_7B });
            yield* enableAiChatMutation;

            expect(yield* repository.getSettings()).toMatchObject({
                isAiEnabled: true,
                isAiChatEnabled: true,
                financeChatModel: FinanceChatModelEnum.APPLE_FOUNDATION
            });
        }).pipe(Effect.provide([appleRecommended, SettingsRepository.layer]), Effect.provideService(Db, testDb))
    );

    it.effect('keeps the chosen model when chat is already enabled', () =>
        Effect.gen(function* () {
            const repository = yield* SettingsRepository;

            yield* repository.update({ isAiEnabled: true, isAiChatEnabled: true, financeChatModel: FinanceChatModelEnum.QWEN_1_7B });
            yield* enableAiChatMutation;

            expect(yield* repository.getSettings()).toMatchObject({
                isAiChatEnabled: true,
                financeChatModel: FinanceChatModelEnum.QWEN_1_7B
            });
        }).pipe(Effect.provide([appleRecommended, SettingsRepository.layer]), Effect.provideService(Db, testDb))
    );
});
