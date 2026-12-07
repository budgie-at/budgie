import { MonobankClient, SyncNetworkError } from '@budgie/sync';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as TestClock from 'effect/testing/TestClock';
import { HttpResponse, http } from 'msw';

import { mockServer } from '../../harness/scenario/mock-server';

const REQUEST_TIMEOUT_MS = 30_000;

describe('monobank/response-body-timeout', () => {
    it.effect('fails with a network error when the response body stalls after the headers arrive', () =>
        Effect.gen(function* () {
            const handled: string[] = [];
            mockServer.use(
                http.get('https://api.monobank.ua/personal/statement/:account/:from/:to', () => {
                    handled.push('statement');

                    return new HttpResponse(
                        new ReadableStream({
                            start: controller => {
                                controller.enqueue(new TextEncoder().encode('['));
                            }
                        }),
                        { headers: { 'Content-Type': 'application/json' } }
                    );
                })
            );

            const fiber = yield* Effect.forkChild(new MonobankClient('test-token', 0).getTransactions('mono-card', 1_700_000_000));
            yield* Effect.yieldNow.pipe(Effect.repeat({ until: () => handled.length > 0 }));
            yield* Effect.yieldNow.pipe(Effect.repeat({ times: 200 }));
            yield* TestClock.adjust(REQUEST_TIMEOUT_MS);

            const error = yield* fiber.pipe(Fiber.join, Effect.flip);

            expect(error).toBeInstanceOf(SyncNetworkError);
        }).pipe(Effect.provide(FetchHttpClient.layer))
    );
});
