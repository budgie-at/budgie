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
    isRegistrationFailing: false,
    reads: new Array<PromiseWithResolvers<object>>()
};

vi.mock('expo-network', () => ({
    NetworkStateType: { NONE: 'NONE', WIFI: 'WIFI', ETHERNET: 'ETHERNET', CELLULAR: 'CELLULAR', UNKNOWN: 'UNKNOWN' },
    getNetworkStateAsync: () => {
        const read = Promise.withResolvers<object>();
        network.reads.push(read);

        return read.promise;
    },
    addNetworkStateListener: (listener: (state: object) => void) => {
        network.registrations += 1;

        if (network.isRegistrationFailing) {
            throw new Error('registration failed');
        }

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

const resolveRead = (index: number, state: object) =>
    Effect.sync(() => {
        network.reads[index].resolve(state);
    }).pipe(Effect.andThen(Effect.promise(() => network.reads[index].promise)), Effect.andThen(TestClock.adjust('0 millis')));

const startPending = Effect.gen(function* () {
    network.registrations = 0;
    network.reads.length = 0;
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
    for (const [moment, event, firstRead, secondRead, expected] of [
        ['Wi-Fi returns after a loss event', offline, wifi, wifi, NetworkTypeEnum.WIFI],
        ['the first Wi-Fi read is stale after a loss event', offline, wifi, offline, NetworkTypeEnum.OFFLINE],
        ['the first offline read is stale after a Wi-Fi event', wifi, offline, wifi, NetworkTypeEnum.WIFI],
        ['the connection drops again after a Wi-Fi event', wifi, offline, offline, NetworkTypeEnum.OFFLINE]
    ] as const) {
        it.effect(`reads once more when ${moment}`, () =>
            Effect.gen(function* () {
                const { first } = yield* startPending;

                expect(network.listeners.size).toBe(1);

                yield* emit(event);
                yield* resolveRead(0, firstRead);
                yield* resolveRead(1, secondRead);

                expect(yield* Fiber.join(first)).toBe(expected);
                expect([network.registrations, network.reads.length]).toEqual([1, 2]);
            }).pipe(provide)
        );
    }

    it.effect('reads once when the first event agrees with the read', () =>
        Effect.gen(function* () {
            const { first } = yield* startPending;
            yield* emit(wifi);
            yield* resolveRead(0, wifi);

            expect(yield* Fiber.join(first)).toBe(NetworkTypeEnum.WIFI);
            expect(network.reads.length).toBe(1);
        }).pipe(provide)
    );

    it.effect('prefers an event published during the second read', () =>
        Effect.gen(function* () {
            const { first } = yield* startPending;
            yield* emit(offline);
            yield* resolveRead(0, wifi);
            yield* emit(wifi);
            yield* resolveRead(1, offline);

            expect(yield* Fiber.join(first)).toBe(NetworkTypeEnum.WIFI);
        }).pipe(provide)
    );

    it.effect('keeps the event when the second read times out', () =>
        Effect.gen(function* () {
            const { first } = yield* startPending;
            yield* emit(offline);
            yield* resolveRead(0, wifi);
            yield* TestClock.adjust('1 second');

            expect(yield* Fiber.join(first)).toBe(NetworkTypeEnum.OFFLINE);
        }).pipe(provide)
    );

    for (const [read, state, expected] of [
        ['a Wi-Fi read', wifi, NetworkTypeEnum.WIFI],
        ['an offline read that no event could ever replace', offline, NetworkTypeEnum.UNKNOWN]
    ] as const) {
        it.effect(`stays usable after a failed listener registration with ${read}`, () =>
            Effect.gen(function* () {
                network.isRegistrationFailing = true;
                const { service, first } = yield* startPending;
                yield* resolveRead(0, state);

                expect(yield* Fiber.join(first)).toBe(expected);
                expect(yield* service.current).toBe(expected);
                expect([network.listeners.size, network.reads.length]).toEqual([0, 1]);
            }).pipe(provide, Effect.ensuring(Effect.sync(() => void (network.isRegistrationFailing = false))))
        );
    }

    it.effect('publishes the initial state and later events through one subscription', () =>
        Effect.gen(function* () {
            const { service, first } = yield* startPending;
            const second = yield* Effect.forkChild(service.current);
            yield* resolveRead(0, offline);

            expect([yield* Fiber.join(first), yield* Fiber.join(second)]).toEqual([NetworkTypeEnum.OFFLINE, NetworkTypeEnum.OFFLINE]);

            yield* emit(wifi);

            expect(yield* service.current).toBe(NetworkTypeEnum.WIFI);
            expect([network.registrations, network.reads.length]).toEqual([1, 1]);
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
            yield* resolveRead(0, offline);

            expect(yield* Fiber.join(second)).toBe(NetworkTypeEnum.OFFLINE);
            expect([network.registrations, network.reads.length]).toEqual([1, 1]);
        }).pipe(provide)
    );
});
