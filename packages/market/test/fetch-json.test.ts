import { AccountRepository, CurrencyEnum } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Clock from 'effect/Clock';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientError from 'effect/http/HttpClientError';
import * as HttpClientResponse from 'effect/http/HttpClientResponse';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as TestClock from 'effect/testing/TestClock';

import { MaxRetryAfter } from '../src/@generic/constant/max-retry-after.constant';
import { fetchJson } from '../src/@generic/utils/fetch-json.util';
import { ExchangeRateRepository } from '../src/exchange-rate/repository/exchange-rate.repository';
import { ExchangeRatesSyncService } from '../src/exchange-rate/service/exchange-rates-sync.service';

import { requireInstrumentByCode, setDefaultInstrument, TestLayer, testSeedService } from './test-context';

type Reply = 'ok' | 'drop' | 'stalledHeaders' | 'stalledBody' | 'invalidBody' | 'shortLimit' | 'longLimit';

const makeScriptedClient = (replies: readonly Reply[]) => {
    const attempts: { readonly at: number; readonly signal: AbortSignal }[] = [];
    const client = HttpClient.make((request, _url, signal) =>
        Effect.gen(function* () {
            const reply = replies[Math.min(attempts.length, replies.length - 1)];
            attempts.push({ at: yield* Clock.currentTimeMillis, signal });

            if (reply === 'drop') {
                return yield* new HttpClientError.HttpClientError({
                    reason: new HttpClientError.TransportError({ request, cause: 'connection dropped' })
                });
            }

            if (reply === 'stalledHeaders') {
                return yield* Effect.never;
            }

            if (reply === 'shortLimit' || reply === 'longLimit') {
                const headers = { 'Retry-After': reply === 'shortLimit' ? '2' : '60' };

                return HttpClientResponse.fromWeb(request, new Response('{}', { status: 429, headers }));
            }

            const okBody = reply === 'invalidBody' ? '{}' : '{"value":1}';

            return HttpClientResponse.fromWeb(request, new Response(reply === 'stalledBody' ? new ReadableStream<Uint8Array>() : okBody));
        })
    );

    return { attempts, layer: Layer.succeed(HttpClient.HttpClient, client) };
};

const runFetch = Effect.fnUntraced(function* (replies: readonly Reply[], maxRetryAfter: Duration.Input = Duration.infinity) {
    const { attempts, layer } = makeScriptedClient(replies);
    const fiber = yield* fetchJson('https://rates.test', Schema.Struct({ value: Schema.Finite }), 5000).pipe(
        Effect.matchCauseEffect({
            onSuccess: () => Effect.map(Clock.currentTimeMillis, ms => ({ ok: true, ms })),
            onFailure: () => Effect.map(Clock.currentTimeMillis, ms => ({ ok: false, ms }))
        }),
        Effect.provide(layer),
        Effect.provideService(MaxRetryAfter, maxRetryAfter),
        Effect.forkChild
    );
    yield* TestClock.adjust('2 minutes');

    return {
        ...(yield* Fiber.join(fiber)),
        attemptedAt: attempts.map(attempt => attempt.at),
        aborted: attempts.map(attempt => attempt.signal.aborted)
    };
});

it.effect('waits out a short Retry-After before the single retry', () =>
    Effect.gen(function* () {
        const result = yield* runFetch(['shortLimit', 'ok'], '5 seconds');

        expect(result).toMatchObject({ ok: true, attemptedAt: [0, 2000] });
    })
);

it.effect('fails without retrying when Retry-After is over the limit', () =>
    Effect.gen(function* () {
        const result = yield* runFetch(['longLimit', 'ok'], '5 seconds');

        expect(result).toMatchObject({ ok: false, ms: 0, attemptedAt: [0], aborted: [true] });
    })
);

it.effect('honors a long Retry-After when no limit is given', () =>
    Effect.gen(function* () {
        const result = yield* runFetch(['longLimit', 'ok']);

        expect(result).toMatchObject({ ok: true, attemptedAt: [0, 60_000] });
    })
);

for (const reply of ['stalledHeaders', 'stalledBody'] as const) {
    it.effect(`times out and aborts both attempts on ${reply}`, () =>
        Effect.gen(function* () {
            const result = yield* runFetch([reply]);

            expect(result).toMatchObject({ ok: false, ms: 10_300, attemptedAt: [0, 5300], aborted: [true, true] });
        })
    );
}

for (const reply of ['drop', 'stalledBody'] as const) {
    it.effect(`recovers on the retry after ${reply}`, () =>
        Effect.gen(function* () {
            const result = yield* runFetch([reply, 'ok']);

            expect(result).toMatchObject({ ok: true, attemptedAt: [0, reply === 'drop' ? 300 : 5300] });
        })
    );
}

it.effect('does not retry a body that fails the schema', () =>
    Effect.gen(function* () {
        const result = yield* runFetch(['invalidBody', 'ok']);

        expect(result).toMatchObject({ ok: false, attemptedAt: [0] });
    })
);

it.effect('finishes a rate-limited sync at once and keeps the stored crypto rate', () => {
    const calls: string[] = [];
    const client = HttpClient.make((request, url) =>
        Effect.sync(() => {
            calls.push(url.hostname);

            return HttpClientResponse.fromWeb(request, new Response('{}', { status: 429, headers: { 'Retry-After': '60' } }));
        })
    );

    return Effect.gen(function* () {
        const usd = yield* requireInstrumentByCode(CurrencyEnum.USD);
        const bitcoin = yield* requireInstrumentByCode('BTC');
        const exchangeRateRepository = yield* ExchangeRateRepository;
        yield* setDefaultInstrument(usd.id);
        yield* testSeedService.account({ instrumentId: usd.id });
        yield* exchangeRateRepository.bulkUpsert([
            { baseInstrumentId: bitcoin.id, quoteInstrumentId: usd.id, rate: 123, source: 'coingecko.com' }
        ]);
        const syncing = yield* (yield* ExchangeRatesSyncService).sync().pipe(Effect.forkChild);
        yield* TestClock.adjust('1 second');

        expect(syncing.pollUnsafe()?._tag).toBe('Success');
        expect(calls.filter(host => host === 'api.exchangerate-api.com')).toHaveLength(1);
        expect((yield* exchangeRateRepository.findAllPairs).find(row => row.baseInstrumentId === bitcoin.id)?.rate).toBe(123);
    }).pipe(
        Effect.provide(
            Layer.mergeAll(TestLayer, AccountRepository.layer, ExchangeRatesSyncService.layer).pipe(
                Layer.provideMerge(Layer.succeed(HttpClient.HttpClient, client))
            )
        )
    );
});
