import { LanguageEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Stream from 'effect/Stream';
import * as TestClock from 'effect/testing/TestClock';
import { vi } from 'vitest';

import { AppleAvailabilityStatusEnum } from '../modules/apple-foundation-models/src/apple-availability-status.enum';
import { AppleUnavailableReasonEnum } from '../modules/apple-foundation-models/src/apple-unavailable-reason.enum';
import { AppleFoundationModelsAvailabilityService } from '../src/finance-chat/service/apple-foundation-models-availability.service';

import { fakeApple } from './fixture/fake-apple-foundation-models-module';

const hoisted = vi.hoisted(() => ({
    appState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) },
    constants: { expoConfig: { extra: { aiEnabled: true } } }
}));

vi.mock('react-native', () => ({ AppState: hoisted.appState }));
vi.mock('expo-constants', () => ({ default: hoisted.constants }));
vi.mock('../modules/apple-foundation-models', async () => ({
    AppleFoundationModelsModule: (await import('./fixture/fake-apple-foundation-models-module')).fakeApple.module
}));

describe('AppleFoundationModelsAvailabilityService', () => {
    it.effect('passes the native availability through', () =>
        Effect.gen(function* () {
            fakeApple.configure({ availability: { status: AppleAvailabilityStatusEnum.AVAILABLE, contextSize: 8192 } });
            hoisted.constants.expoConfig.extra.aiEnabled = true;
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
            hoisted.constants.expoConfig.extra.aiEnabled = true;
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
            fakeApple.configure({
                availability: { status: AppleAvailabilityStatusEnum.UNAVAILABLE, reason: AppleUnavailableReasonEnum.MODEL_NOT_READY }
            });
            const service = yield* AppleFoundationModelsAvailabilityService.make;
            const fiber = yield* Stream.runCollect(Stream.take(service.changes, 2)).pipe(Effect.forkChild);

            yield* Effect.yieldNow;
            yield* TestClock.adjust('5 seconds');
            fakeApple.setAvailability({ status: AppleAvailabilityStatusEnum.AVAILABLE, contextSize: 4096 });
            yield* TestClock.adjust('5 seconds');

            expect(Array.from(yield* Fiber.join(fiber))).toEqual([
                { status: AppleAvailabilityStatusEnum.UNAVAILABLE, reason: AppleUnavailableReasonEnum.MODEL_NOT_READY },
                { status: AppleAvailabilityStatusEnum.AVAILABLE, contextSize: 4096 }
            ]);
            expect(Array.from(yield* Stream.runCollect(Stream.take(service.changes, 1)))).toEqual([
                { status: AppleAvailabilityStatusEnum.AVAILABLE, contextSize: 4096 }
            ]);
        })
    );
});
