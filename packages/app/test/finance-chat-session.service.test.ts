import { FinanceChatModelEnum, SettingsRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as Semaphore from 'effect/Semaphore';
import * as SubscriptionRef from 'effect/SubscriptionRef';
import { vi } from 'vitest';

import { Workload } from '../src/@generic/service/workload.service';
import { AiSubsystemNameEnum } from '../src/ai/enum/ai-subsystem-name.enum';
import { AiModelResidencyService } from '../src/ai/service/ai-model-residency.service';
import { FinanceChatSessionService } from '../src/finance-chat/service/finance-chat-session.service';
import { DEFAULT_SETTINGS } from '../src/settings/constants/default-settings.constant';

import { inertDbLayer } from './fixture/inert-db-layer';

vi.mock('../src/ai/service/ai-model-residency.service', async () => ({
    AiModelResidencyService: (await import('./fixture/mock-modules')).tagModule('Residency')
}));

const calls: { acquired: AiSubsystemNameEnum[]; released: AiSubsystemNameEnum[]; isReady: boolean } = {
    acquired: [],
    released: [],
    isReady: true
};

const makeLayer = (financeChatModel: FinanceChatModelEnum) =>
    Layer.effect(FinanceChatSessionService, FinanceChatSessionService.make).pipe(
        Layer.provide([
            Layer.mock(SettingsRepository)({ getSettings: () => Effect.succeed({ ...DEFAULT_SETTINGS, financeChatModel }) }),
            Layer.mock(AiModelResidencyService)({
                drainLock: Semaphore.makeUnsafe(1),
                acquire: subsystem =>
                    Effect.sync(() => {
                        calls.acquired.push(subsystem);

                        return calls.isReady;
                    }),
                release: subsystem =>
                    Effect.sync(() => {
                        calls.released.push(subsystem);
                    })
            })
        ]),
        Layer.provideMerge(Workload.layer),
        Layer.provideMerge(FetchHttpClient.layer),
        Layer.provideMerge(inertDbLayer)
    );

const openAndCount = Effect.gen(function* () {
    calls.acquired.length = 0;
    calls.released.length = 0;
    const session = yield* FinanceChatSessionService;
    const workload = yield* Workload;

    const inside = yield* Effect.scoped(
        Effect.gen(function* () {
            const isReady = yield* session.open();
            const foreground = yield* SubscriptionRef.get(workload.foregroundCount);

            return { isReady, foreground, releasedWhileOpen: calls.released.length };
        })
    );

    return {
        inside,
        acquired: calls.acquired,
        released: calls.released,
        foregroundAfter: yield* SubscriptionRef.get(workload.foregroundCount)
    };
});

describe('FinanceChatSessionService', () => {
    it.effect('holds the chat model lease and a foreground slot for Qwen and frees both with the scope', () =>
        Effect.gen(function* () {
            expect(yield* openAndCount).toEqual({
                inside: { isReady: true, foreground: 1, releasedWhileOpen: 0 },
                acquired: [AiSubsystemNameEnum.CHAT],
                released: [AiSubsystemNameEnum.CHAT],
                foregroundAfter: 0
            });
        }).pipe(Effect.provide(makeLayer(FinanceChatModelEnum.QWEN_1_7B)))
    );

    it.effect('reports a model that is not ready and still releases the lease', () =>
        Effect.gen(function* () {
            calls.acquired.length = 0;
            calls.released.length = 0;
            calls.isReady = false;
            const session = yield* FinanceChatSessionService;

            const isReady = yield* Effect.scoped(session.open());

            calls.isReady = true;

            expect(isReady).toBe(false);
            expect(calls.released).toEqual([AiSubsystemNameEnum.CHAT]);
        }).pipe(Effect.provide(makeLayer(FinanceChatModelEnum.QWEN_1_7B)))
    );

    it.effect('takes no lease for Apple Foundation Models but still holds the foreground slot', () =>
        Effect.gen(function* () {
            expect(yield* openAndCount).toEqual({
                inside: { isReady: true, foreground: 1, releasedWhileOpen: 0 },
                acquired: [],
                released: [],
                foregroundAfter: 0
            });
        }).pipe(Effect.provide(makeLayer(FinanceChatModelEnum.APPLE_FOUNDATION)))
    );
});
