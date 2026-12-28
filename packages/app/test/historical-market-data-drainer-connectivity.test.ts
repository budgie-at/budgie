import { vi } from 'bun:test';

import { AccountRepository, InstrumentMarketDataJobStatusEnum, InstrumentRepository } from '@budgie/contracts';
import { SplitAdjustmentService } from '@budgie/ledger';
import { HistoricalMarketDataService, InstrumentMarketDataJobRepository, MarketPricedRevaluationService } from '@budgie/market';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as TestClock from 'effect/testing/TestClock';

import { isDefined } from '@rnw-community/shared';

import { NetworkService } from '../src/@generic/service/network.service';
import { Workload } from '../src/@generic/service/workload.service';
import { HistoricalMarketDataDrainerService } from '../src/market-data/service/historical-market-data-drainer.service';

import { inertDbLayer } from './fixture/inert-db-layer';

import type { InstrumentMarketDataJobEntityInterface } from '@budgie/contracts';

const network = { isConnected: true, listeners: new Set<(state: object) => void>() };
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
    getNetworkStateAsync: () => Promise.resolve(toNetworkState()),
    addNetworkStateListener: (listener: (state: object) => void) => {
        network.listeners.add(listener);

        return { remove: () => void network.listeners.delete(listener) };
    }
}));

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

const makeHarness = (jobCount: number, failure: Effect.Effect<void>) => {
    const queue = Array.from({ length: jobCount }, (_, id) => makeJob(id));
    const stored: number[] = [];
    const reconciliations: number[] = [];
    const layer = Layer.effect(HistoricalMarketDataDrainerService, HistoricalMarketDataDrainerService.make).pipe(
        Layer.provide([
            Layer.mock(HistoricalMarketDataService)({
                enqueueAccounts: () => Effect.void,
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
            Layer.mock(InstrumentRepository)({ getAll: Effect.succeed([]) }),
            Layer.mock(InstrumentMarketDataJobRepository)({ hasActiveForInstruments: () => Effect.sync(() => queue.length > 0) }),
            Layer.mock(AccountRepository)({}),
            Layer.mock(MarketPricedRevaluationService)({ runCryptoStrictValuationStep: () => Effect.void }),
            Layer.mock(SplitAdjustmentService)({ reconcile: () => Effect.sync(() => void reconciliations.push(stored.length)) })
        ]),
        Layer.provide(NetworkService.layer),
        Layer.provideMerge(Workload.layer),
        Layer.provide([inertDbLayer, FetchHttpClient.layer])
    );
    const drain = Effect.gen(function* () {
        const drainer = yield* HistoricalMarketDataDrainerService;
        yield* drainer.scheduleDrain();
        yield* TestClock.adjust('1 minute');
    });

    return { queue, stored, reconciliations, layer, drain };
};

describe('HistoricalMarketDataDrainerService connectivity', () => {
    it.effect('keeps attempts while offline across repeated starts and drains once after reconnecting', () => {
        const harness = makeHarness(3, Effect.void);

        return Effect.gen(function* () {
            yield* setConnected(false);
            yield* harness.drain;
            yield* harness.drain;

            expect(harness.queue.map(job => job.attempts)).toEqual([0, 0, 0]);
            expect(harness.reconciliations).toEqual([]);

            yield* setConnected(true);
            yield* TestClock.adjust('1 minute');

            expect(harness.stored).toEqual([0, 1, 2]);
            expect(harness.reconciliations).toEqual([3]);
        }).pipe(Effect.provide(harness.layer));
    });

    it.effect('spends only the in-flight attempt when the connection drops during a job', () => {
        const harness = makeHarness(
            3,
            Effect.suspend(() =>
                harness.stored.length === 1 ? emitConnected(false).pipe(Effect.andThen(Effect.die('lost'))) : Effect.void
            )
        );

        return Effect.gen(function* () {
            yield* setConnected(true);
            yield* harness.drain;

            expect(harness.queue.map(job => job.attempts)).toEqual([0, 1]);
            expect(harness.reconciliations).toEqual([]);
        }).pipe(Effect.provide(harness.layer));
    });

    it.effect('does not resume a cancelled drain on reconnect', () => {
        const harness = makeHarness(2, Effect.void);

        return Effect.gen(function* () {
            const drainer = yield* HistoricalMarketDataDrainerService;
            yield* setConnected(false);
            yield* harness.drain;
            yield* drainer.cancelScheduledDrain;
            yield* setConnected(true);
            yield* TestClock.adjust('1 minute');

            expect(harness.stored).toEqual([]);
            expect(harness.reconciliations).toEqual([]);
        }).pipe(Effect.provide(harness.layer));
    });

    it.effect('reconciles offline when no price job is waiting', () => {
        const harness = makeHarness(0, Effect.void);

        return Effect.gen(function* () {
            yield* setConnected(false);
            yield* harness.drain;

            expect(harness.reconciliations).toEqual([0]);
        }).pipe(Effect.provide(harness.layer));
    });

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
