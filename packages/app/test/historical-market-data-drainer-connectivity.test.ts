import { vi } from 'bun:test';

import { AccountRepository, InstrumentMarketDataJobStatusEnum } from '@budgie/contracts';
import { SplitAdjustmentService } from '@budgie/ledger';
import { HistoricalMarketDataService, MarketPricedRevaluationService } from '@budgie/market';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Latch from 'effect/Latch';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as TestClock from 'effect/testing/TestClock';

import { isDefined } from '@rnw-community/shared';

import { NetworkService } from '../src/@generic/service/network.service';
import { Workload } from '../src/@generic/service/workload.service';
import { HistoricalMarketDataDrainerService } from '../src/market-data/service/historical-market-data-drainer.service';

import { inertDbLayer } from './fixture/inert-db-layer';

import type { InstrumentMarketDataJobEntityInterface } from '@budgie/contracts';

const network = {
    isConnected: true,
    listeners: new Set<(state: object) => void>(),
    pendingRead: Option.none<Promise<object>>()
};
const toNetworkState = () => ({ type: network.isConnected ? 'WIFI' : 'NONE', isConnected: network.isConnected });
const emitConnected = (isConnected: boolean) =>
    Effect.sync(() => {
        network.isConnected = isConnected;
        network.listeners.forEach(listener => {
            listener(toNetworkState());
        });
    });
const setConnected = (isConnected: boolean) => emitConnected(isConnected).pipe(Effect.andThen(TestClock.adjust('0 millis')));

vi.mock('@lingui/core/macro', () => ({ msg: (message: unknown) => message, t: (parts: TemplateStringsArray) => parts.join('') }));
vi.mock('expo-network', () => ({
    NetworkStateType: { NONE: 'NONE', WIFI: 'WIFI', ETHERNET: 'ETHERNET', CELLULAR: 'CELLULAR', UNKNOWN: 'UNKNOWN' },
    getNetworkStateAsync: () => Option.getOrElse(network.pendingRead, () => Promise.resolve(toNetworkState())),
    addNetworkStateListener: (listener: (state: object) => void) => {
        network.listeners.add(listener);

        return { remove: () => void network.listeners.delete(listener) };
    }
}));

const reconnect = setConnected(true).pipe(Effect.andThen(TestClock.adjust('1 minute')));

const holdLane = Effect.gen(function* () {
    const workload = yield* Workload;
    const laneHeld = yield* Latch.make(false);
    yield* Effect.forkChild(workload.runUser(laneHeld.await));

    return laneHeld;
});

const makeJob = (id: number): InstrumentMarketDataJobEntityInterface => ({
    id,
    instrumentId: id,
    quoteInstrumentId: 0,
    fromDate: '2026-01-01',
    toDate: '2026-01-02',
    status: InstrumentMarketDataJobStatusEnum.PENDING,
    priority: 0,
    attempts: 0,
    lockedAt: null,
    completedAt: null,
    lastError: null,
    isRefetch: false,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    deletedAt: null
});

const makeHarness = (
    jobCount: number,
    failure: Effect.Effect<void>,
    reconcile: (call: number) => Effect.Effect<void> = () => Effect.void
) => {
    const queue = Array.from({ length: jobCount }, (_, id) => makeJob(id));
    const stored: number[] = [];
    const reconciliations: number[] = [];
    const valuationSteps: number[] = [];
    const hooks: { onEligibilityCheck: Effect.Effect<unknown> } = { onEligibilityCheck: Effect.void };
    const layer = Layer.effect(HistoricalMarketDataDrainerService, HistoricalMarketDataDrainerService.make).pipe(
        Layer.provide([
            Layer.mock(HistoricalMarketDataService)({
                enqueueAccounts: () => Effect.void,
                hasClaimableJob: Effect.suspend(() => hooks.onEligibilityCheck).pipe(Effect.andThen(Effect.sync(() => queue.length > 0))),
                claimNextJob: Effect.sync(() => {
                    const job = queue.shift();

                    return isDefined(job) ? { ...job, attempts: job.attempts + 1 } : job;
                }),
                fetchJobData: () =>
                    Effect.suspend(() => (network.isConnected ? failure : Effect.die('offline'))).pipe(
                        Effect.as({ prices: [], rates: [], unsupportedInstruments: [], events: [] })
                    ),
                storeJobData: job => Effect.sync(() => void stored.push(job.id)),
                failJob: job => Effect.sync(() => void (job.attempts < 3 && queue.push(job)))
            }),
            Layer.mock(AccountRepository)({}),
            Layer.mock(MarketPricedRevaluationService)({
                runCryptoStrictValuationStep: () => Effect.sync(() => void valuationSteps.push(stored.length))
            }),
            Layer.mock(SplitAdjustmentService)({
                reconcile: () =>
                    Effect.suspend(() => {
                        reconciliations.push(stored.length);

                        return reconcile(reconciliations.length);
                    })
            })
        ]),
        Layer.provideMerge(NetworkService.layer),
        Layer.provideMerge(Workload.layer),
        Layer.provide([inertDbLayer, FetchHttpClient.layer])
    );
    const drain = Effect.gen(function* () {
        const drainer = yield* HistoricalMarketDataDrainerService;
        const networkService = yield* NetworkService;
        yield* networkService.current;
        yield* TestClock.adjust('0 millis');
        expect(network.listeners.size).toBe(1);
        yield* drainer.scheduleDrain();
        yield* TestClock.adjust('1 minute');
    });

    return { queue, stored, reconciliations, valuationSteps, hooks, layer, drain };
};

describe('HistoricalMarketDataDrainerService connectivity', () => {
    it.effect('keeps attempts while offline across repeated starts and drains once after reconnecting', () => {
        const harness = makeHarness(3, Effect.void);

        return Effect.gen(function* () {
            yield* setConnected(false);
            yield* harness.drain;
            yield* harness.drain;

            expect(harness.queue.map(job => job.attempts)).toEqual([0, 0, 0]);
            expect(harness.reconciliations).toEqual([0]);
            expect(harness.valuationSteps).toEqual([]);

            yield* reconnect;

            expect(harness.stored).toEqual([0, 1, 2]);
            expect(harness.reconciliations).toEqual([0, 3]);
            expect(harness.valuationSteps).toEqual([3]);
        }).pipe(Effect.provide(harness.layer));
    });

    it.effect('spends only the in-flight attempt when the connection drops during a job', () => {
        let hasDropped = false;
        const harness = makeHarness(
            3,
            Effect.suspend(() => {
                if (hasDropped || harness.stored.length !== 1) {
                    return Effect.void;
                }

                hasDropped = true;

                return emitConnected(false).pipe(Effect.andThen(Effect.die('lost')));
            })
        );

        return Effect.gen(function* () {
            yield* setConnected(true);
            yield* harness.drain;

            expect(harness.queue.map(job => job.attempts)).toEqual([0, 1]);
            expect(harness.reconciliations).toEqual([1]);
            expect(harness.valuationSteps).toEqual([]);

            yield* reconnect;

            expect(harness.stored).toEqual([0, 2, 1]);
            expect(harness.reconciliations).toEqual([1, 3]);
            expect(harness.valuationSteps).toEqual([3]);
        }).pipe(Effect.provide(harness.layer));
    });

    for (const [moment, jobCount, lateJobs] of [
        ['loses the connection while the claim is queued', 2, 0],
        ['adds a job to an empty queue while already offline', 0, 2]
    ] as const) {
        it.effect(`spends no attempt when it ${moment}`, () => {
            const harness = makeHarness(jobCount, Effect.void);

            return Effect.gen(function* () {
                const laneHeld = yield* holdLane;
                yield* setConnected(lateJobs === 0);
                yield* harness.drain;
                yield* setConnected(false);
                harness.queue.push(...Array.from({ length: lateJobs }, (_, id) => makeJob(id)));
                yield* laneHeld.open;
                yield* TestClock.adjust('1 minute');

                expect(harness.queue.map(job => job.attempts)).toEqual([0, 0]);
                expect(harness.reconciliations).toEqual([0]);

                yield* reconnect;

                expect(harness.stored).toEqual([0, 1]);
            }).pipe(Effect.provide(harness.layer));
        });
    }

    it.effect('fetches when a reconnect arrives while the initial network read is pending', () => {
        const harness = makeHarness(1, Effect.void);
        const read = Promise.withResolvers<object>();

        return Effect.gen(function* () {
            const drainer = yield* HistoricalMarketDataDrainerService;
            network.isConnected = false;
            network.pendingRead = Option.some(read.promise);
            const stale = toNetworkState();
            yield* drainer.scheduleDrain();
            yield* TestClock.adjust('510 millis');
            network.pendingRead = Option.none();
            yield* setConnected(true);
            read.resolve(stale);
            yield* Effect.promise(() => read.promise);
            yield* TestClock.adjust('1 minute');

            expect(harness.stored).toEqual([0]);
        }).pipe(Effect.ensuring(Effect.sync(() => void (network.pendingRead = Option.none()))), Effect.provide(harness.layer));
    });

    it.effect('keeps waiting when background work is interrupted while the lane is busy and already offline', () => {
        const harness = makeHarness(2, Effect.void);

        return Effect.gen(function* () {
            const workload = yield* Workload;
            const laneHeld = yield* holdLane;
            yield* setConnected(false);
            yield* harness.drain;
            yield* workload.interruptBackground;
            yield* laneHeld.open;
            yield* reconnect;

            expect(harness.stored).toEqual([0, 1]);
        }).pipe(Effect.provide(harness.layer));
    });

    it.effect('claims as soon as the connection returns, within a short reconnect window', () => {
        const harness = makeHarness(1, Effect.sleep('800 millis'));

        return Effect.gen(function* () {
            yield* setConnected(false);
            yield* harness.drain;
            yield* setConnected(true);
            yield* TestClock.adjust('1 second');
            yield* setConnected(false);

            expect(harness.stored).toEqual([0]);
        }).pipe(Effect.provide(harness.layer));
    });

    it.effect('reconciles offline when no price job is waiting', () => {
        const harness = makeHarness(0, Effect.void);

        return Effect.gen(function* () {
            yield* setConnected(false);
            yield* harness.drain;

            expect(harness.reconciliations).toEqual([0]);
            expect(harness.valuationSteps).toEqual([0]);
        }).pipe(Effect.provide(harness.layer));
    });

    it.effect('keeps waiting for the connection when the offline pass fails', () => {
        const harness = makeHarness(2, Effect.void, call => (call === 1 ? Effect.die('locked') : Effect.void));

        return Effect.gen(function* () {
            yield* setConnected(false);
            yield* harness.drain;
            yield* reconnect;

            expect(harness.stored).toEqual([0, 1]);
            expect(harness.reconciliations).toEqual([0, 2]);
        }).pipe(Effect.provide(harness.layer));
    });

    it.effect('keeps waiting for the connection when the queued offline pass is interrupted', () => {
        const harness = makeHarness(2, Effect.void);

        return Effect.gen(function* () {
            const workload = yield* Workload;
            const laneHeld = yield* Latch.make(false);
            harness.hooks.onEligibilityCheck = Effect.forkDetach(workload.runUser(laneHeld.await), { startImmediately: true });
            yield* setConnected(false);
            yield* harness.drain;
            expect(harness.reconciliations).toEqual([]);
            yield* workload.interruptBackground;
            yield* laneHeld.open;
            yield* reconnect;

            expect(harness.stored).toEqual([0, 1]);
            expect(harness.reconciliations).toEqual([2]);
        }).pipe(Effect.provide(harness.layer));
    });

    for (const [moment, offlinePass] of [
        ['while waiting', Effect.void],
        ['during the offline pass', Effect.never]
    ] as const) {
        it.effect(`does not resume a drain cancelled ${moment}`, () => {
            const harness = makeHarness(2, Effect.void, () => offlinePass);

            return Effect.gen(function* () {
                const drainer = yield* HistoricalMarketDataDrainerService;
                const workload = yield* Workload;
                yield* setConnected(false);
                yield* harness.drain;
                yield* drainer.cancelScheduledDrain;
                yield* reconnect;
                yield* workload.run(Effect.void);

                expect(harness.stored).toEqual([]);
                expect(harness.reconciliations).toEqual([0]);
            }).pipe(Effect.provide(harness.layer));
        });
    }

    it.effect('keeps retrying provider failures while connected', () => {
        const harness = makeHarness(2, Effect.die('503'));

        return Effect.gen(function* () {
            yield* setConnected(true);
            yield* harness.drain;

            expect(harness.stored).toEqual([]);
            expect(harness.queue).toEqual([]);
            expect(harness.reconciliations).toEqual([0]);
        }).pipe(Effect.provide(harness.layer));
    });
});
