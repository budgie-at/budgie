import {
    ExchangeRateEntityTable,
    InstrumentPriceProviderEnum,
    InstrumentRepository,
    InstrumentTypeEnum,
    convertFromMicroUnits,
    convertToMicroUnits
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { ne } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientResponse from 'effect/http/HttpClientResponse';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';
import * as TestClock from 'effect/testing/TestClock';

import { ResponseBodyTimeout } from '../src/@generic/constant/response-body-timeout.constant';
import { fetchJson } from '../src/@generic/utils/fetch-json.util';
import { ExchangeRateRepository } from '../src/exchange-rate/repository/exchange-rate.repository';
import { ExchangeRatesSyncService } from '../src/exchange-rate/service/exchange-rates-sync.service';
import { ExchangeRatesService } from '../src/exchange-rate/service/exchange-rates.service';

import { requireInstrumentByCode, setDefaultInstrument, TestLayer, testDb } from './test-context';

type Behaviour = 'healthy' | 'trickle' | 'stall' | 'silent' | 'fail' | 'limited';
type Provider = 'fiat' | 'crypto';

const encodeBody = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
const bodies = {
    fiat: { base: 'EUR', date: '2026-01-01', rates: { USD: 1.25 } },
    crypto: { 'coin-slow': { eur: 200 } }
};

const responseInits: Partial<Record<Behaviour, ResponseInit>> = {
    fail: { status: 400 },
    limited: { status: 429, headers: { 'Retry-After': '3600' } }
};

const makeProviderLayer = (behaviours: Record<Provider, Behaviour>) =>
    Layer.succeed(
        HttpClient.HttpClient,
        HttpClient.make((request, url) => {
            const provider = url.hostname === 'api.coingecko.com' ? 'crypto' : 'fiat';
            const behaviour = behaviours[provider];

            if (behaviour === 'silent') {
                return Effect.never;
            }

            const bytes = Effect.sleep(behaviour === 'trickle' ? '30 seconds' : 0).pipe(
                Effect.as(new TextEncoder().encode(encodeBody(bodies[provider])))
            );
            const body = behaviour === 'stall' ? Stream.never : Stream.fromEffect(bytes);

            return Stream.toReadableStreamEffect(body).pipe(
                Effect.map(stream => HttpClientResponse.fromWeb(request, new Response(stream, responseInits[behaviour])))
            );
        })
    );

const seedCrypto = Effect.flatMap(InstrumentRepository, instrumentRepository =>
    instrumentRepository.create({
        code: 'SLOW',
        name: 'SLOW',
        symbol: 'SLOW',
        type: InstrumentTypeEnum.CRYPTO,
        priceProvider: InstrumentPriceProviderEnum.COINGECKO,
        providerInstrumentId: 'coin-slow'
    })
);

const prepare = Effect.fnUntraced(function* (storedDollarRate: number | null) {
    const euro = yield* requireInstrumentByCode('EUR');
    const dollar = yield* requireInstrumentByCode('USD');
    const coin = yield* seedCrypto;
    yield* setDefaultInstrument(euro.id);
    yield* testDb.delete(ExchangeRateEntityTable);

    if (storedDollarRate !== null) {
        const repository = yield* ExchangeRateRepository;

        yield* repository.bulkUpsert([
            { baseInstrumentId: euro.id, quoteInstrumentId: dollar.id, rate: storedDollarRate, source: 'exchangerate-api.com' },
            { baseInstrumentId: dollar.id, quoteInstrumentId: euro.id, rate: 1 / storedDollarRate, source: 'exchangerate-api.com' }
        ]);
    }

    const readRate = (baseId: number, quoteId: number) =>
        Effect.flatMap(ExchangeRateRepository, repository => repository.findByBaseAndQuoteIds(baseId, quoteId)).pipe(
            Effect.map(rate => rate?.rate ?? null)
        );

    return {
        dollar: readRate(euro.id, dollar.id),
        inverseDollar: readRate(dollar.id, euro.id),
        coin: readRate(coin.id, euro.id)
    };
});

const convertHundredDollars = Effect.gen(function* () {
    const euro = yield* requireInstrumentByCode('EUR');
    const dollar = yield* requireInstrumentByCode('USD');
    const { amount } = yield* (yield* ExchangeRatesService).convert(dollar.id, euro.id, convertToMicroUnits(100));

    return convertFromMicroUnits(amount);
});

const settle = TestClock.withLive(Effect.sleep(20));

const advance = (duration: `${number} ${'second' | 'seconds' | 'minutes'}`) =>
    TestClock.adjust(duration).pipe(Effect.andThen(settle), Effect.andThen(TestClock.adjust('10 millis')), Effect.andThen(settle));

const startSync = Effect.gen(function* () {
    const service = yield* ExchangeRatesSyncService;
    const syncing = yield* service.sync().pipe(Effect.forkChild({ startImmediately: true }));
    yield* settle;

    return syncing;
});

const testLayer = (behaviours: Record<Provider, Behaviour>) =>
    Layer.mergeAll(TestLayer, ExchangeRatesService.layer, ExchangeRatesSyncService.layer).pipe(
        Layer.provideMerge(makeProviderLayer(behaviours))
    );

describe('exchange rate sync with a slow or failing provider', () => {
    for (const [stalled, rounds] of [
        ['fiat', 1],
        ['crypto', 2]
    ] as const) {
        const behaviours: Record<Provider, Behaviour> = { fiat: 'healthy', crypto: 'healthy', [stalled]: 'stall' };

        it.effect(`gives up on stalled ${stalled} bodies after 60 seconds each and syncs again later`, () =>
            Effect.gen(function* () {
                const stored = yield* prepare(1.1);
                const first = yield* startSync;

                for (let round = 1; round < rounds; round += 1) {
                    yield* advance('60 seconds');
                }

                yield* advance('59 seconds');
                expect(first.pollUnsafe()).toBeUndefined();

                yield* advance('2 seconds');
                expect(first.pollUnsafe()).toBeDefined();
                expect(yield* stored.dollar).toBe(stalled === 'fiat' ? 1.1 : 1.25);
                expect(yield* stored.coin).toBe(stalled === 'crypto' ? null : 200);

                behaviours[stalled] = 'healthy';
                yield* advance('5 minutes');
                const second = yield* startSync;
                yield* advance('1 second');

                expect(second.pollUnsafe()).toBeDefined();
                expect(yield* stored.dollar).toBe(1.25);
                expect(yield* stored.coin).toBe(200);
            }).pipe(Effect.provide(testLayer(behaviours)))
        );
    }

    it.effect('leaves the body of requests outside the latest rate sync unlimited', () =>
        Effect.gen(function* () {
            const request = yield* fetchJson('https://api.frankfurter.dev/v2/rates', Schema.Unknown, 10_000).pipe(
                Effect.forkChild({ startImmediately: true })
            );
            yield* advance('60 minutes');

            expect(request.pollUnsafe()).toBeUndefined();
        }).pipe(Effect.provide(makeProviderLayer({ fiat: 'stall', crypto: 'stall' })))
    );

    it.effect('stores rates whose bodies take 30 seconds to arrive', () =>
        Effect.gen(function* () {
            const stored = yield* prepare(1.1);
            yield* startSync;
            yield* advance('31 seconds');
            yield* advance('31 seconds');

            expect(yield* stored.dollar).toBe(1.25);
            expect(yield* stored.coin).toBe(200);
        }).pipe(Effect.provide(testLayer({ fiat: 'trickle', crypto: 'trickle' })))
    );

    it.effect('keeps the stored rates when the requests fail', () =>
        Effect.gen(function* () {
            const stored = yield* prepare(1.1);
            yield* startSync;
            yield* advance('1 second');

            expect(yield* stored.dollar).toBe(1.1);
            expect(yield* stored.inverseDollar).toBe(1 / 1.1);
        }).pipe(Effect.provide(testLayer({ fiat: 'fail', crypto: 'fail' })))
    );

    for (const [stored, keptCode, behaviour, failure] of [
        ['no dollar rate', null, 'stall', 'the body stalls'],
        ['only the euro to dollar rate', 'EUR', 'stall', 'the body stalls'],
        ['only the euro to dollar rate', 'EUR', 'silent', 'no response arrives'],
        ['only the euro to dollar rate', 'EUR', 'fail', 'the request fails'],
        ['only the dollar to euro rate', 'USD', 'stall', 'the body stalls'],
        ['only the dollar to euro rate', 'USD', 'silent', 'no response arrives'],
        ['only the dollar to euro rate', 'USD', 'fail', 'the request fails']
    ] as const) {
        const behaviours: Record<Provider, Behaviour> = { fiat: behaviour, crypto: 'healthy' };

        it.effect(`adds no dollar rate next to ${stored} when ${failure} and stores the next response`, () =>
            Effect.gen(function* () {
                const { dollar, inverseDollar, coin } = yield* prepare(1.1);
                const keptId = keptCode === null ? 0 : (yield* requireInstrumentByCode(keptCode)).id;
                yield* testDb.delete(ExchangeRateEntityTable).where(ne(ExchangeRateEntityTable.baseInstrumentId, keptId));
                yield* startSync;
                yield* advance('61 seconds');

                expect(yield* dollar).toBe(keptCode === 'EUR' ? 1.1 : null);
                expect(yield* inverseDollar).toBe(keptCode === 'USD' ? 1 / 1.1 : null);
                expect(yield* coin).toBe(200);
                expect(yield* convertHundredDollars).toBeCloseTo(keptCode === null ? 100 : 100 / 1.1, 5);

                behaviours.fiat = 'healthy';
                yield* advance('5 minutes');
                yield* startSync;
                yield* advance('1 second');

                expect(yield* dollar).toBe(1.25);
                expect(yield* inverseDollar).toBe(1 / 1.25);
            }).pipe(Effect.provide(testLayer(behaviours)))
        );
    }

    it.effect('waits out a long Retry-After from both providers before the sync ends', () => {
        const behaviours: Record<Provider, Behaviour> = { fiat: 'limited', crypto: 'limited' };

        return Effect.gen(function* () {
            const { dollar, coin } = yield* prepare(1.1);
            const syncing = yield* startSync;
            yield* advance('59 minutes');

            expect(syncing.pollUnsafe()).toBeUndefined();
            expect(yield* dollar).toBe(1.1);

            Object.assign(behaviours, { fiat: 'healthy', crypto: 'healthy' });
            yield* advance('2 minutes');

            expect(syncing.pollUnsafe()).toBeDefined();
            expect(yield* dollar).toBe(1.25);
            expect(yield* coin).toBe(200);
        }).pipe(Effect.provide(testLayer(behaviours)));
    });

    for (const [behaviour, tag] of [
        ['stall', 'ResponseBodyTimeoutError'],
        ['silent', 'TimeoutError']
    ] as const) {
        it.effect(`reports a ${behaviour} response as ${tag}`, () =>
            Effect.gen(function* () {
                const request = yield* fetchJson('https://api.exchangerate-api.com/v4/latest/EUR', Schema.Unknown, 5000).pipe(
                    Effect.provideService(ResponseBodyTimeout, '60 seconds'),
                    Effect.flip,
                    Effect.forkChild({ startImmediately: true })
                );
                yield* advance('6 seconds');
                yield* advance('61 seconds');

                expect(yield* Fiber.join(request)).toMatchObject({ _tag: tag });
            }).pipe(Effect.provide(makeProviderLayer({ fiat: behaviour, crypto: behaviour })))
        );
    }

    it.effect('stores the placeholder dollar rate when the first request fails', () =>
        Effect.gen(function* () {
            const stored = yield* prepare(null);
            yield* startSync;
            yield* advance('1 second');

            expect(yield* stored.dollar).toBe(1);
            expect(yield* stored.inverseDollar).toBe(1);
        }).pipe(Effect.provide(testLayer({ fiat: 'fail', crypto: 'fail' })))
    );
});
