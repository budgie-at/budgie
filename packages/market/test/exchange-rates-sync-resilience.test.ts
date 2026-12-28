import { AccountRepository, CurrencyEnum } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import { sql } from 'drizzle-orm';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientError from 'effect/http/HttpClientError';
import * as HttpClientResponse from 'effect/http/HttpClientResponse';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as TestClock from 'effect/testing/TestClock';

import { ExchangeRateRepository } from '../src/exchange-rate/repository/exchange-rate.repository';
import { ExchangeRatesSyncService } from '../src/exchange-rate/service/exchange-rates-sync.service';

import { requireInstrumentByCode, setDefaultInstrument, TestLayer, testDb, testSeedService } from './test-context';

type Reply =
    | { readonly kind: 'ok'; readonly afterMs?: number; readonly bodyAfterMs?: number }
    | { readonly kind: 'limit'; readonly seconds: number }
    | { readonly kind: 'drop' }
    | { readonly kind: 'serverError' }
    | { readonly kind: 'stalledBody' };

const STORED_RATE = 123;
const FRESH_RATE = 456;
const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
const CRYPTO_HOST = 'api.coingecko.com';

const makeWorld = (reply: (cryptoCall: number, atMs: number) => Reply, fiatReply: Reply = { kind: 'ok' }) => {
    const calls: { readonly host: string; readonly at: number; readonly signal: AbortSignal }[] = [];
    const client = HttpClient.make((request, url, signal) =>
        Effect.gen(function* () {
            const at = yield* Clock.currentTimeMillis;
            const isCrypto = url.hostname === CRYPTO_HOST;
            calls.push({ host: url.hostname, at, signal });
            const outcome: Reply = isCrypto ? reply(calls.filter(call => call.host === CRYPTO_HOST).length, at) : fiatReply;
            const body = encodeJson(
                isCrypto
                    ? Object.fromEntries((url.searchParams.get('ids') ?? '').split(',').map(id => [id, { usd: FRESH_RATE }]))
                    : { base: 'USD', date: '2026-01-02', rates: {} }
            );
            yield* Effect.sleep(outcome.kind === 'ok' ? (outcome.afterMs ?? 500) : 500);

            if (outcome.kind === 'drop') {
                return yield* new HttpClientError.HttpClientError({
                    reason: new HttpClientError.TransportError({ request, cause: 'connection dropped' })
                });
            }

            if (outcome.kind === 'serverError') {
                return HttpClientResponse.fromWeb(request, new Response('{}', { status: 500 }));
            }

            if (outcome.kind === 'limit') {
                const headers = { 'Retry-After': String(outcome.seconds) };

                return HttpClientResponse.fromWeb(request, new Response('{}', { status: 429, headers }));
            }

            if (outcome.kind === 'stalledBody') {
                return HttpClientResponse.fromWeb(request, new Response(new ReadableStream<Uint8Array>()));
            }

            const { bodyAfterMs = 0 } = outcome;

            if (bodyAfterMs === 0) {
                return HttpClientResponse.fromWeb(request, new Response(body));
            }

            const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
            const writer = writable.getWriter();
            yield* Effect.sleep(bodyAfterMs).pipe(
                Effect.andThen(Effect.promise(() => Promise.all([writer.write(new TextEncoder().encode(body)), writer.close()]))),
                Effect.forkDetach
            );

            return HttpClientResponse.fromWeb(request, new Response(readable));
        })
    );

    return {
        calls,
        cryptoCalls: () => calls.filter(call => call.host === CRYPTO_HOST),
        layer: Layer.mergeAll(TestLayer, AccountRepository.layer, ExchangeRatesSyncService.layer).pipe(
            Layer.provideMerge(Layer.succeed(HttpClient.HttpClient, client))
        )
    };
};

const dropThenLimit =
    (seconds: number) =>
    (call: number): Reply => {
        if (call === 1) {
            return { kind: 'drop' };
        }

        return call === 2 ? { kind: 'limit', seconds } : { kind: 'ok' };
    };

const seed = Effect.gen(function* () {
    const usd = yield* requireInstrumentByCode(CurrencyEnum.USD);
    const bitcoin = yield* requireInstrumentByCode('BTC');
    const exchangeRateRepository = yield* ExchangeRateRepository;
    yield* setDefaultInstrument(usd.id);
    yield* testSeedService.account({ instrumentId: usd.id });
    yield* exchangeRateRepository.bulkUpsert([
        { baseInstrumentId: bitcoin.id, quoteInstrumentId: usd.id, rate: STORED_RATE, source: 'coingecko.com' }
    ]);

    return {
        service: yield* ExchangeRatesSyncService,
        readRate: Effect.map(exchangeRateRepository.findAllPairs, rows => rows.find(row => row.baseInstrumentId === bitcoin.id)?.rate),
        readFreshCount: Effect.map(exchangeRateRepository.findAllPairs, rows => rows.filter(row => row.rate === FRESH_RATE).length)
    };
});

const startSync = Effect.fnUntraced(function* (service: typeof ExchangeRatesSyncService.Service) {
    const startedAt = yield* Clock.currentTimeMillis;
    let doneAfterMs: number | null = null;
    const fiber = yield* service.sync().pipe(
        Effect.andThen(Clock.currentTimeMillis),
        Effect.tap(now => Effect.sync(() => (doneAfterMs = now - startedAt))),
        Effect.forkChild
    );

    return { fiber, doneAfterMs: () => doneAfterMs };
});

const advanceTo = (atMs: number) => Effect.flatMap(Clock.currentTimeMillis, now => TestClock.adjust(atMs - now));

const interruptSyncAfter = Effect.fnUntraced(function* (atMs: number) {
    const { service, readRate } = yield* seed;
    const sync = yield* startSync(service);
    yield* advanceTo(atMs);
    yield* Fiber.interrupt(sync.fiber);

    return { readRate };
});

it.effect('returns at once on a long Retry-After and stores the rates when it ends', () => {
    const world = makeWorld((_call, at) => (at < 60_000 ? { kind: 'limit', seconds: 60 } : { kind: 'ok' }));

    return Effect.gen(function* () {
        const { service, readRate } = yield* seed;
        const sync = yield* startSync(service);
        yield* advanceTo(60_000);

        expect(sync.doneAfterMs()).toBe(500);
        expect(yield* readRate).toBe(STORED_RATE);
        expect(world.cryptoCalls()).toHaveLength(4);

        yield* advanceTo(62_000);

        expect(yield* readRate).toBe(FRESH_RATE);
        expect(world.cryptoCalls().filter(call => call.at > 0 && call.at < 60_500)).toStrictEqual([]);
    }).pipe(Effect.provide(world.layer));
});

it.effect('keeps later syncs away from a blocked provider while other providers refresh', () => {
    const world = makeWorld((_call, at) => (at < 600_000 ? { kind: 'limit', seconds: 600 } : { kind: 'ok' }));

    return Effect.gen(function* () {
        const { service, readRate } = yield* seed;
        yield* startSync(service);
        yield* advanceTo(310_000);
        const second = yield* startSync(service);
        yield* advanceTo(320_000);

        expect(second.doneAfterMs()).toBe(500);
        expect(world.cryptoCalls()).toHaveLength(4);
        expect(world.calls.filter(call => call.host === 'api.exchangerate-api.com')).toHaveLength(2);

        yield* advanceTo(605_000);

        expect(yield* readRate).toBe(FRESH_RATE);
        expect(world.cryptoCalls().filter(call => call.at > 0 && call.at < 600_500)).toStrictEqual([]);
    }).pipe(Effect.provide(world.layer));
});

it.effect('stores healthy batches at once when another batch is limited', () => {
    const world = makeWorld(call => (call === 1 ? { kind: 'limit', seconds: 60 } : { kind: 'ok' }));

    return Effect.gen(function* () {
        const { service, readFreshCount } = yield* seed;
        yield* startSync(service);
        yield* advanceTo(10_000);
        const early = yield* readFreshCount;

        expect(early).toBeGreaterThan(0);

        yield* advanceTo(62_000);

        expect(yield* readFreshCount).toBeGreaterThan(early);
    }).pipe(Effect.provide(world.layer));
});

it.effect('holds a queued batch until a short deadline', () => {
    const world = makeWorld(call => (call === 1 ? { kind: 'limit', seconds: 2 } : { kind: 'ok' }));

    return Effect.gen(function* () {
        const { service } = yield* seed;
        const sync = yield* startSync(service);
        yield* advanceTo(10_000);

        expect(sync.doneAfterMs()).toBeLessThan(5000);
        expect(world.cryptoCalls().map(call => call.at)).toStrictEqual([0, 0, 0, 0, 2500, 2500]);
    }).pipe(Effect.provide(world.layer));
});

it.effect('does not retry a dropped request while the provider is blocked', () => {
    const world = makeWorld(dropThenLimit(60));

    return Effect.gen(function* () {
        const { service } = yield* seed;
        yield* startSync(service);
        yield* advanceTo(70_000);

        expect(world.cryptoCalls().filter(call => call.at > 500 && call.at < 60_500)).toStrictEqual([]);
    }).pipe(Effect.provide(world.layer));
});

const withAdjustableWallClock = <A, E, R>(offsetMs: () => number, effect: Effect.Effect<A, E, R>) =>
    Effect.clockWith(testClock =>
        Effect.provideService(effect, Clock.Clock, {
            currentTimeMillisUnsafe: () => testClock.currentTimeMillisUnsafe() + offsetMs(),
            currentTimeMillis: Effect.sync(() => testClock.currentTimeMillisUnsafe() + offsetMs()),
            currentTimeNanosUnsafe: () => testClock.currentTimeNanosUnsafe(),
            currentTimeNanos: testClock.currentTimeNanos,
            monotonicTimeNanosUnsafe: () => testClock.monotonicTimeNanosUnsafe(),
            monotonicTimeNanos: testClock.monotonicTimeNanos,
            sleep: duration => testClock.sleep(duration)
        })
    );

it.effect('keeps the asked delay when the device clock moves back', () => {
    const world = makeWorld(call => (call <= 4 ? { kind: 'limit', seconds: 60 } : { kind: 'ok' }));
    let offsetMs = 0;

    return Effect.gen(function* () {
        const { service, readRate } = yield* seed;
        yield* withAdjustableWallClock(() => offsetMs, startSync(service));
        yield* TestClock.adjust(1000);
        offsetMs = -3_600_000;
        yield* TestClock.adjust(61_000);

        expect(yield* readRate).toBe(FRESH_RATE);
    }).pipe(Effect.provide(world.layer));
});

it.effect('keeps the asked delay when the device clock moves forward', () => {
    const world = makeWorld(() => ({ kind: 'limit', seconds: 600 }));
    let offsetMs = 0;

    return Effect.gen(function* () {
        const { service } = yield* seed;
        yield* withAdjustableWallClock(() => offsetMs, startSync(service));
        yield* TestClock.adjust(10_000);
        offsetMs = 3_600_000;
        yield* withAdjustableWallClock(() => offsetMs, startSync(service));
        yield* TestClock.adjust(10_000);

        expect(world.cryptoCalls()).toHaveLength(4);
    }).pipe(Effect.provide(world.layer));
});

it.effect('waits for a slow body instead of cutting it off', () => {
    const world = makeWorld(() => ({ kind: 'ok', bodyAfterMs: 30_000 }));

    return Effect.gen(function* () {
        const { service, readRate } = yield* seed;
        const sync = yield* startSync(service);
        yield* advanceTo(29_000);

        expect(sync.doneAfterMs()).toBe(10_000);
        expect(yield* readRate).toBe(STORED_RATE);

        yield* advanceTo(62_000);

        expect(yield* readRate).toBe(FRESH_RATE);
        expect(world.cryptoCalls()).toHaveLength(5);
    }).pipe(Effect.provide(world.layer));
});

it.effect('abandons a stalled body when the next sync asks again', () => {
    const world = makeWorld((_call, at) => (at < 300_000 ? { kind: 'stalledBody' } : { kind: 'ok' }));

    return Effect.gen(function* () {
        const { service, readRate } = yield* seed;
        const first = yield* startSync(service);
        yield* advanceTo(310_000);

        expect(first.doneAfterMs()).toBe(10_000);
        expect(yield* readRate).toBe(STORED_RATE);

        yield* startSync(service);
        yield* advanceTo(330_000);

        expect(yield* readRate).toBe(FRESH_RATE);
        expect(
            world
                .cryptoCalls()
                .slice(0, 4)
                .map(call => call.signal.aborted)
        ).toStrictEqual([true, true, true, true]);
    }).pipe(Effect.provide(world.layer));
});

for (const kind of ['drop', 'serverError'] as const) {
    it.effect(`asks a provider again a minute after ${kind}, but not a refreshed one`, () => {
        const world = makeWorld((_call, at) => (at < 30_000 ? { kind } : { kind: 'ok' }));

        return Effect.gen(function* () {
            const { service, readRate } = yield* seed;
            yield* startSync(service);
            yield* advanceTo(90_000);
            yield* startSync(service);
            yield* advanceTo(120_000);

            expect(yield* readRate).toBe(FRESH_RATE);
            expect(world.calls.filter(call => call.host === 'api.exchangerate-api.com')).toHaveLength(1);
        }).pipe(Effect.provide(world.layer));
    });
}

it.effect('waits out a short deadline that arrives before a retry', () => {
    const world = makeWorld(dropThenLimit(2));

    return Effect.gen(function* () {
        const { service, readRate, readFreshCount } = yield* seed;
        yield* startSync(service);
        yield* advanceTo(20_000);
        const freshCount = yield* readFreshCount;
        yield* advanceTo(400_000);
        yield* startSync(service);
        yield* advanceTo(410_000);

        expect(yield* readRate).toBe(FRESH_RATE);
        expect(freshCount).toBe(yield* readFreshCount);
    }).pipe(Effect.provide(world.layer));
});

it.effect('keeps the retry of a queued batch for a real failure', () => {
    const world = makeWorld(call => {
        if (call === 1) {
            return { kind: 'limit', seconds: 60 };
        }

        return call === 5 || call === 6 ? { kind: 'drop' } : { kind: 'ok' };
    });

    return Effect.gen(function* () {
        const { service } = yield* seed;
        yield* startSync(service);
        yield* advanceTo(70_000);

        expect(world.cryptoCalls()).toHaveLength(7);
    }).pipe(Effect.provide(world.layer));
});

it.effect('keeps the longest deadline when a shorter one follows', () => {
    const world = makeWorld(call => {
        if (call === 1) {
            return { kind: 'limit', seconds: 600 };
        }

        return call === 2 ? { kind: 'limit', seconds: 6 } : { kind: 'ok' };
    });

    return Effect.gen(function* () {
        const { service } = yield* seed;
        yield* startSync(service);
        yield* advanceTo(599_000);

        expect(world.cryptoCalls().filter(call => call.at > 500)).toStrictEqual([]);
    }).pipe(Effect.provide(world.layer));
});

it.effect('leaves a batch that is still downloading alone while its provider is blocked', () => {
    const world = makeWorld(call => {
        if (call === 1) {
            return { kind: 'limit', seconds: 600 };
        }

        return call === 2 ? { kind: 'ok', bodyAfterMs: 400_000 } : { kind: 'ok' };
    });

    return Effect.gen(function* () {
        const { service } = yield* seed;
        yield* startSync(service);
        yield* advanceTo(310_000);
        yield* startSync(service);
        yield* advanceTo(320_000);

        expect(world.cryptoCalls()[1]?.signal.aborted).toBe(false);
    }).pipe(Effect.provide(world.layer));
});

it.effect('does not wait for a new base currency while its provider is blocked', () => {
    const world = makeWorld(() => ({ kind: 'limit', seconds: 600 }));

    return Effect.gen(function* () {
        const { service } = yield* seed;
        yield* startSync(service);
        yield* advanceTo(30_000);
        yield* setDefaultInstrument((yield* requireInstrumentByCode(CurrencyEnum.EUR)).id);
        const second = yield* startSync(service);
        yield* advanceTo(40_000);

        expect(second.doneAfterMs()).toBeLessThan(1000);
    }).pipe(Effect.provide(world.layer));
});

it.effect('stores what already arrived when the caller is interrupted', () => {
    const world = makeWorld(() => ({ kind: 'ok' }), { kind: 'ok', afterMs: 8000 });

    return Effect.gen(function* () {
        const { readRate } = yield* interruptSyncAfter(2000);

        expect(yield* readRate).toBe(FRESH_RATE);
    }).pipe(Effect.provide(world.layer));
});

it.effect('asks again at once after the rates could not be written', () => {
    const world = makeWorld(() => ({ kind: 'ok' }));

    return Effect.gen(function* () {
        const { service, readRate } = yield* seed;
        yield* testDb.run(sql`CREATE TRIGGER reject_rates BEFORE UPDATE ON exchange_rates BEGIN SELECT RAISE(ABORT, 'full'); END`);
        const failed = yield* startSync(service);
        yield* advanceTo(2000);
        yield* testDb.run(sql`DROP TRIGGER reject_rates`);
        yield* startSync(service);
        yield* advanceTo(4000);

        expect(failed.doneAfterMs()).toBeNull();
        expect(yield* readRate).toBe(FRESH_RATE);
    }).pipe(Effect.provide(world.layer));
});

it.effect('keeps a released retry when the caller is interrupted', () => {
    const world = makeWorld((_call, at) => (at < 60_000 ? { kind: 'limit', seconds: 60 } : { kind: 'ok' }), {
        kind: 'ok',
        afterMs: 8000
    });

    return Effect.gen(function* () {
        const { readRate } = yield* interruptSyncAfter(2000);
        yield* advanceTo(70_000);

        expect(yield* readRate).toBe(FRESH_RATE);
    }).pipe(Effect.provide(world.layer));
});

it.effect('cancels the requests it is waiting for when the caller is interrupted', () => {
    const world = makeWorld(() => ({ kind: 'ok', afterMs: 3000 }));

    return Effect.gen(function* () {
        const { service, readRate } = yield* seed;
        const sync = yield* startSync(service);
        yield* advanceTo(1000);
        yield* Fiber.interrupt(sync.fiber);
        yield* advanceTo(10_000);

        expect(yield* readRate).toBe(STORED_RATE);
        expect(world.cryptoCalls().every(call => call.signal.aborted)).toBe(true);
    }).pipe(Effect.provide(world.layer));
});

it.effect('cancels a pending retry when the service shuts down', () => {
    const world = makeWorld(() => ({ kind: 'limit', seconds: 60 }));

    return Effect.gen(function* () {
        yield* Effect.gen(function* () {
            const { service } = yield* seed;
            yield* startSync(service);
            yield* advanceTo(1000);
        }).pipe(Effect.provide(world.layer));
        yield* advanceTo(120_000);

        expect(world.cryptoCalls()).toHaveLength(4);
    });
});
