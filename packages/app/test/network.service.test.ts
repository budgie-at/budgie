import { vi } from 'bun:test';

import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as TestClock from 'effect/testing/TestClock';

import { NetworkTypeEnum } from '../src/@generic/enum/network-type.enum';
import { NetworkService } from '../src/@generic/service/network.service';

const offline = { type: 'NONE', isConnected: false };
const wifi = { type: 'WIFI', isConnected: true };

const network = {
    listeners: new Set<(state: object) => void>(),
    registrations: 0,
    reads: 0,
    sample: Promise.withResolvers<object>()
};

vi.mock('expo-network', () => ({
    NetworkStateType: { NONE: 'NONE', WIFI: 'WIFI', ETHERNET: 'ETHERNET', CELLULAR: 'CELLULAR', UNKNOWN: 'UNKNOWN' },
    getNetworkStateAsync: () => {
        network.reads += 1;

        return network.sample.promise;
    },
    addNetworkStateListener: (listener: (state: object) => void) => {
        network.registrations += 1;
        network.listeners.add(listener);

        return { remove: () => void network.listeners.delete(listener) };
    }
}));

const emit = (state: object) =>
    Effect.sync(() => {
        network.listeners.forEach(listener => {
            listener(state);
        });
    }).pipe(Effect.andThen(TestClock.adjust('0 millis')));

const resolveSample = (state: object) =>
    Effect.sync(() => {
        network.sample.resolve(state);
    }).pipe(Effect.andThen(Effect.promise(() => network.sample.promise)));

const startPending = Effect.gen(function* () {
    network.registrations = 0;
    network.reads = 0;
    network.sample = Promise.withResolvers<object>();
    const service = yield* NetworkService;
    const first = yield* Effect.forkChild(service.current);
    yield* TestClock.adjust('0 millis');

    return { service, first };
});

const provide = <A, E>(effect: Effect.Effect<A, E, NetworkService>) =>
    effect.pipe(
        Effect.provide(NetworkService.layer),
        Effect.ensuring(
            Effect.sync(() => {
                expect(network.listeners.size).toBe(0);
            })
        )
    );

describe('NetworkService startup', () => {
    it.effect('keeps an event published while the initial read is pending over the late stale state', () =>
        Effect.gen(function* () {
            const { service, first } = yield* startPending;

            expect(network.listeners.size).toBe(1);

            yield* emit(wifi);
            yield* resolveSample(offline);

            expect(yield* Fiber.join(first)).toBe(NetworkTypeEnum.WIFI);
            expect(yield* service.current).toBe(NetworkTypeEnum.WIFI);
        }).pipe(provide)
    );

    it.effect('publishes the initial state and later events through one subscription', () =>
        Effect.gen(function* () {
            const { service, first } = yield* startPending;
            const second = yield* Effect.forkChild(service.current);
            yield* resolveSample(offline);

            expect([yield* Fiber.join(first), yield* Fiber.join(second)]).toEqual([NetworkTypeEnum.OFFLINE, NetworkTypeEnum.OFFLINE]);

            yield* emit(wifi);

            expect(yield* service.current).toBe(NetworkTypeEnum.WIFI);
            expect([network.registrations, network.reads]).toEqual([1, 1]);
        }).pipe(provide)
    );

    it.effect('stays unknown after the read timeout until an event arrives', () =>
        Effect.gen(function* () {
            const { service, first } = yield* startPending;
            yield* TestClock.adjust('1 second');

            expect(yield* Fiber.join(first)).toBe(NetworkTypeEnum.UNKNOWN);

            yield* emit(offline);

            expect(yield* service.current).toBe(NetworkTypeEnum.OFFLINE);
        }).pipe(provide)
    );

    it.effect('finishes starting once when its first caller is interrupted', () =>
        Effect.gen(function* () {
            const { service, first } = yield* startPending;
            yield* Fiber.interrupt(first);
            const second = yield* Effect.forkChild(service.current);
            yield* TestClock.adjust('0 millis');
            yield* resolveSample(offline);

            expect(yield* Fiber.join(second)).toBe(NetworkTypeEnum.OFFLINE);
            expect([network.registrations, network.reads]).toEqual([1, 1]);
        }).pipe(provide)
    );
});
