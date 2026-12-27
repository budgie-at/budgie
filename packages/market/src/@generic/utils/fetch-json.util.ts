import * as Effect from 'effect/Effect';
import { flow } from 'effect/Function';
import * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientResponse from 'effect/http/HttpClientResponse';
import * as Schedule from 'effect/Schedule';

import { MaxRetryAfter } from '../constant/max-retry-after.constant';

import type * as Schema from 'effect/Schema';

export const fetchJson = Effect.fn('fetchJson')(function* <S extends Schema.ConstraintDecoder<unknown>>(
    url: string,
    schema: S,
    timeoutMs: number,
    urlParams: Record<string, string | number> = {}
) {
    const maxRetryAfter = yield* MaxRetryAfter;
    const client = (yield* HttpClient.HttpClient).pipe(
        HttpClient.filterStatusOk,
        HttpClient.tap(response => response.arrayBuffer),
        HttpClient.withScope,
        HttpClient.transformResponse(flow(Effect.timeout(timeoutMs), Effect.scoped)),
        HttpClient.retryTransient({
            retryOn: 'errors-only',
            times: 1,
            schedule: Schedule.exponential(300).pipe(Schedule.while(HttpClient.retryAfterAtMost(maxRetryAfter)))
        })
    );
    const response = yield* client.get(url, { urlParams });

    return yield* HttpClientResponse.schemaBodyJson(schema)(response);
});
