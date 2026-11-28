import { Db, FinanceChatModelEnum, SettingsRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { testDb } from '../../harness/scenario/test-db';

describe('AI chat settings', () => {
    it.effect('defaults chat off on the Qwen model and persists a model change', () =>
        Effect.gen(function* () {
            const repository = yield* SettingsRepository;

            expect(yield* repository.getSettings()).toMatchObject({
                isAiChatEnabled: false,
                financeChatModel: FinanceChatModelEnum.QWEN_1_7B
            });

            yield* repository.update({ financeChatModel: FinanceChatModelEnum.APPLE_FOUNDATION, isAiChatEnabled: true });

            expect(yield* repository.getSettings()).toMatchObject({
                isAiChatEnabled: true,
                financeChatModel: FinanceChatModelEnum.APPLE_FOUNDATION
            });
        }).pipe(Effect.provide(SettingsRepository.layer), Effect.provideService(Db, testDb))
    );

    it.effect('defaults the model notice to not dismissed and persists the dismissal', () =>
        Effect.gen(function* () {
            const repository = yield* SettingsRepository;

            expect(yield* repository.getSettings()).toMatchObject({ isFinanceChatModelNoticeDismissed: false });

            yield* repository.update({ isFinanceChatModelNoticeDismissed: true });

            expect(yield* repository.getSettings()).toMatchObject({ isFinanceChatModelNoticeDismissed: true });
        }).pipe(Effect.provide(SettingsRepository.layer), Effect.provideService(Db, testDb))
    );
});
