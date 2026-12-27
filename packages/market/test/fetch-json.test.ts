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

const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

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

const runRateLimitedSyncs = Effect.fnUntraced(function* (
    retryAfterSeconds: number,
    syncStartsMs: readonly number[],
    limitedCalls = Number.POSITIVE_INFINITY
) {
    const calls: { readonly host: string; readonly at: number }[] = [];
    let blockedUntilMs: number | null = null;
    const client = HttpClient.make((request, url) =>
        Effect.gen(function* () {
            const at = yield* Clock.currentTimeMillis;
            calls.push({ host: url.hostname, at });
            const hostCalls = calls.filter(call => call.host === url.hostname).length;
            yield* Effect.sleep(500);
            const isCrypto = url.hostname === 'api.coingecko.com';

            if (isCrypto && hostCalls <= limitedCalls && (blockedUntilMs === null || at < blockedUntilMs)) {
                blockedUntilMs ??= at + 500 + retryAfterSeconds * 1000;
                const headers = { 'Retry-After': String(retryAfterSeconds) };

                return HttpClientResponse.fromWeb(request, new Response('{}', { status: 429, headers }));
            }

            const body = isCrypto
                ? Object.fromEntries((url.searchParams.get('ids') ?? '').split(',').map(id => [id, { usd: 456 }]))
                : { base: 'USD', date: '2026-01-02', rates: {} };

            return HttpClientResponse.fromWeb(request, new Response(encodeJson(body)));
        })
    );

    return yield* Effect.gen(function* () {
        const usd = yield* requireInstrumentByCode(CurrencyEnum.USD);
        const bitcoin = yield* requireInstrumentByCode('BTC');
        const exchangeRateRepository = yield* ExchangeRateRepository;
        const service = yield* ExchangeRatesSyncService;
        yield* setDefaultInstrument(usd.id);
        yield* testSeedService.account({ instrumentId: usd.id });
        yield* exchangeRateRepository.bulkUpsert([
            { baseInstrumentId: bitcoin.id, quoteInstrumentId: usd.id, rate: 123, source: 'coingecko.com' }
        ]);
        const syncs: { readonly crypto: number[]; readonly fiat: number; readonly isDone: boolean; readonly rate?: number }[] = [];

        for (const startMs of syncStartsMs) {
            yield* TestClock.adjust(startMs - (yield* Clock.currentTimeMillis));
            const previous = calls.length;
            const syncing = yield* service.sync().pipe(Effect.forkChild);
            yield* TestClock.adjust('10 seconds');
            const own = calls.slice(previous);
            syncs.push({
                crypto: own.filter(call => call.host === 'api.coingecko.com').map(call => call.at),
                fiat: own.filter(call => call.host === 'api.exchangerate-api.com').length,
                isDone: syncing.pollUnsafe()?._tag === 'Success',
                rate: (yield* exchangeRateRepository.findAllPairs).find(row => row.baseInstrumentId === bitcoin.id)?.rate
            });
        }

        return syncs;
    }).pipe(
        Effect.provide(
            Layer.mergeAll(TestLayer, AccountRepository.layer, ExchangeRatesSyncService.layer).pipe(
                Layer.provideMerge(Layer.succeed(HttpClient.HttpClient, client))
            )
        )
    );
});

it.effect('sends nothing to a rate-limited provider until its deadline, across syncs', () =>
    Effect.gen(function* () {
        const [limited, stillLimited, recovered] = yield* runRateLimitedSyncs(600, [0, 310_000, 620_000]);

        expect(limited).toMatchObject({ crypto: [0, 0, 0, 0], fiat: 1, isDone: true, rate: 123 });
        expect(stillLimited).toMatchObject({ crypto: [], fiat: 1, isDone: true, rate: 123 });
        expect(recovered).toMatchObject({ fiat: 1, isDone: true, rate: 456 });
        expect(recovered.crypto).toHaveLength(5);
    })
);

it.effect('holds a queued batch until a short deadline and then completes every batch', () =>
    Effect.gen(function* () {
        const [sync] = yield* runRateLimitedSyncs(2, [0], 1);

        expect(sync).toMatchObject({ isDone: true, rate: 456 });
        expect(sync.crypto).toStrictEqual([0, 0, 0, 0, 2500, 2500]);
    })
);
