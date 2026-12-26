import { vi } from 'bun:test';

import { LanguageEnum } from '@budgie/contracts';
import { beforeEach, describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Stream from 'effect/Stream';
import * as TestClock from 'effect/testing/TestClock';

import { AppleAvailabilityStatusEnum } from '../modules/apple-foundation-models/src/apple-availability-status.enum';
import { AppleUnavailableReasonEnum } from '../modules/apple-foundation-models/src/apple-unavailable-reason.enum';
import { AppleFoundationModelsAvailabilityService } from '../src/ai/service/apple-foundation-models-availability.service';

import { fakeApple } from './fixture/fake-apple-foundation-models-module';

import type { AppleAvailabilityType } from '../modules/apple-foundation-models/src/apple-availability.type';

const hoisted = vi.hoisted(() => ({
    appStateHandlers: new Set<(state: string) => void>(),
    appState: {
        currentState: 'active',
        addEventListener: (_eventName: string, handler: (state: string) => void) => {
            hoisted.appStateHandlers.add(handler);

            return {
                remove: () => {
                    hoisted.appStateHandlers.delete(handler);
                }
            };
        }
    },
    constants: { expoConfig: { extra: { aiEnabled: true } } }
}));

vi.mock('react-native', () => ({ AppState: hoisted.appState }));
vi.mock('expo-constants', () => ({ default: hoisted.constants }));
vi.mock('../modules/apple-foundation-models', async () => ({
    AppleFoundationModelsModule: (await import('./fixture/fake-apple-foundation-models-module')).fakeApple.module
}));

const NOT_READY: AppleAvailabilityType = {
    status: AppleAvailabilityStatusEnum.UNAVAILABLE,
    reason: AppleUnavailableReasonEnum.MODEL_NOT_READY
};
const DISABLED: AppleAvailabilityType = {
    status: AppleAvailabilityStatusEnum.UNAVAILABLE,
    reason: AppleUnavailableReasonEnum.APPLE_INTELLIGENCE_DISABLED
};
const AVAILABLE: AppleAvailabilityType = { status: AppleAvailabilityStatusEnum.AVAILABLE, contextSize: 4096 };

const collectTwoChanges = Effect.gen(function* () {
    fakeApple.configure({ availability: NOT_READY });
    const service = yield* AppleFoundationModelsAvailabilityService.make;
    const fiber = yield* Stream.runCollect(Stream.take(service.changes, 2)).pipe(Effect.forkChild);

    yield* TestClock.adjust('1 millis');

    return { service, fiber };
});

describe('AppleFoundationModelsAvailabilityService', () => {
    beforeEach(() => {
        hoisted.constants.expoConfig.extra.aiEnabled = true;
        hoisted.appStateHandlers.clear();
    });

    it.effect('passes the native availability through', () =>
        Effect.gen(function* () {
            fakeApple.configure({ availability: { status: AppleAvailabilityStatusEnum.AVAILABLE, contextSize: 8192 } });
            const service = yield* AppleFoundationModelsAvailabilityService.make;

            expect(yield* service.read).toEqual({ status: AppleAvailabilityStatusEnum.AVAILABLE, contextSize: 8192 });
        })
    );

    it.effect('reports the platform as unavailable when AI is disabled in this build', () =>
        Effect.gen(function* () {
            fakeApple.configure();
            hoisted.constants.expoConfig.extra.aiEnabled = false;
            const service = yield* AppleFoundationModelsAvailabilityService.make;

            expect(yield* service.read).toEqual({
                status: AppleAvailabilityStatusEnum.UNAVAILABLE,
                reason: AppleUnavailableReasonEnum.PLATFORM
            });
            expect(yield* service.supportsLanguage(LanguageEnum.EN)).toBe(false);
        })
    );

    it.effect('asks the native module whether the app language is supported', () =>
        Effect.gen(function* () {
            fakeApple.configure({ supportedLocales: ['en', 'de'] });
            const service = yield* AppleFoundationModelsAvailabilityService.make;

            expect(yield* service.supportsLanguage(LanguageEnum.DE)).toBe(true);
            expect(yield* service.supportsLanguage(LanguageEnum.UK)).toBe(false);
        })
    );

    it.effect('emits the first value, skips repeats and emits a change', () =>
        Effect.gen(function* () {
            const { service, fiber } = yield* collectTwoChanges;

            yield* TestClock.adjust('5 seconds');
            fakeApple.setAvailability(AVAILABLE);
            yield* TestClock.adjust('5 seconds');

            expect(Array.from(yield* Fiber.join(fiber))).toEqual([NOT_READY, AVAILABLE]);
            expect(Array.from(yield* Stream.runCollect(Stream.take(service.changes, 1)))).toEqual([AVAILABLE]);
        })
    );

    it.effect('stops polling once settled, re-reads on app foreground and removes its listener when done', () =>
        Effect.gen(function* () {
            fakeApple.configure({ availability: DISABLED });
            const service = yield* AppleFoundationModelsAvailabilityService.make;
            const fiber = yield* Stream.runCollect(Stream.take(service.changes, 2)).pipe(Effect.forkChild);

            yield* TestClock.adjust('1 millis');
            fakeApple.setAvailability(AVAILABLE);
            yield* TestClock.adjust('10 seconds');

            expect(hoisted.appStateHandlers.size).toBe(1);
            hoisted.appStateHandlers.forEach(handler => {
                handler('active');
            });

            expect(Array.from(yield* Fiber.join(fiber))).toEqual([DISABLED, AVAILABLE]);
            expect(hoisted.appStateHandlers.size).toBe(0);
        })
    );
});
