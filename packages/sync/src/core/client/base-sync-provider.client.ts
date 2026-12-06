import * as Effect from 'effect/Effect';
import * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import * as HttpClientResponse from 'effect/http/HttpClientResponse';
import * as Option from 'effect/Option';
import * as Schedule from 'effect/Schedule';
import * as Schema from 'effect/Schema';

import { isDefined } from '@rnw-community/shared';

import {
    HTTP_STATUS_BAD_REQUEST,
    HTTP_STATUS_FORBIDDEN,
    HTTP_STATUS_TOO_MANY_REQUESTS,
    HTTP_STATUS_UNAUTHORIZED
} from '../constant/http-status.constant';
import { SYNC_RETRY_STATUS_CODES } from '../constant/sync-retry-status-codes.constant';
import { SYNC_TIMEOUT_MS } from '../constant/sync-timeout-ms.constant';
import { SyncInvalidResponseError } from '../error/sync-invalid-response.error';
import { SyncNetworkError } from '../error/sync-network.error';
import { SyncRateLimitedError } from '../error/sync-rate-limited.error';
import { SyncUnauthorizedError } from '../error/sync-unauthorized.error';
import { summarizeSchemaIssues } from '../utils/summarize-schema-issues.util';

import type { SyncProviderEnum } from '../enum/sync-provider.enum';
import type { SyncError } from '../interface/sync-error.type';
import type * as Duration from 'effect/Duration';
import type * as Headers from 'effect/http/Headers';
import type * as HttpClientError from 'effect/http/HttpClientError';
import type { HttpMethod } from 'effect/http/HttpMethod';

export abstract class BaseSyncProviderClient {
    private static readonly RETRY_LIMIT = 3;

    private static readonly ApiErrorSchema = Schema.Struct({
        code: Schema.optional(Schema.Union([Schema.String, Schema.Finite])),
        error: Schema.String.pipe(Schema.NullOr, Schema.optional),
        errorDescription: Schema.optional(Schema.String),
        message: Schema.optional(Schema.String),
        msg: Schema.optional(Schema.String)
    });

    protected readonly retryStatusCodes: readonly number[] = SYNC_RETRY_STATUS_CODES;
    protected readonly retryMethods: readonly HttpMethod[] = ['GET'];
    protected readonly retryBaseDelay: Duration.Input = '300 millis';

    private readonly execute = Effect.fn('BaseSyncProviderClient.execute')(
        function* (this: BaseSyncProviderClient, endpoint: string, method: HttpMethod, body: unknown) {
            const client = (yield* HttpClient.HttpClient).pipe(
                HttpClient.tap(response =>
                    Effect.sync(() => {
                        this.onResponseHeaders(response.headers, endpoint);
                    })
                ),
                HttpClient.filterStatusOk,
                HttpClient.retry({
                    times: this.retryMethods.includes(method) ? BaseSyncProviderClient.RETRY_LIMIT : 0,
                    schedule: Schedule.exponential(this.retryBaseDelay),
                    while: error => !isDefined(error.response) || this.retryStatusCodes.includes(error.response.status)
                })
            );

            const request = HttpClientRequest.make(method)(`${this.baseUrl}${endpoint}`, { headers: this.headers });

            return yield* client.execute(isDefined(body) ? HttpClientRequest.bodyJsonUnsafe(request, body) : request);
        },
        effect => effect.pipe(Effect.catch(error => this.toSyncError(error)))
    );

    private readonly toSyncError = Effect.fn('BaseSyncProviderClient.toSyncError')(function* (
        this: BaseSyncProviderClient,
        error: HttpClientError.HttpClientError
    ) {
        const { provider } = this;

        if (!isDefined(error.response)) {
            return yield* SyncNetworkError.make({ provider, message: 'Network error' });
        }

        const { response } = error;
        const apiErrorOption = yield* HttpClientResponse.schemaBodyJson(BaseSyncProviderClient.ApiErrorSchema)(response).pipe(
            Effect.option
        );
        const apiError = Option.getOrUndefined(apiErrorOption);
        const message = apiError?.msg ?? apiError?.message ?? apiError?.errorDescription ?? `HTTP ${response.status}`;

        return yield* this.classifyApiError(response.status, message, apiError?.error ?? apiError?.code, response.headers);
    });

    protected abstract readonly provider: SyncProviderEnum;
    protected abstract readonly baseUrl: string;
    protected abstract readonly headers: Record<string, string>;

    protected fetchJson<S extends Schema.ConstraintDecoder<unknown>>(
        schema: S,
        endpoint: string,
        method: HttpMethod = 'GET',
        body: unknown = null
    ) {
        return this.execute(endpoint, method, body).pipe(
            Effect.flatMap(HttpClientResponse.schemaBodyJson(schema, { errors: 'all' })),
            Effect.timeout(SYNC_TIMEOUT_MS),
            Effect.catchTags({
                SchemaError: error =>
                    Effect.fail(
                        SyncInvalidResponseError.make({
                            provider: this.provider,
                            message: `Unexpected response shape: ${summarizeSchemaIssues(error.issue)}`
                        })
                    ),
                HttpClientError: () => Effect.fail(SyncNetworkError.make({ provider: this.provider, message: 'Network error' })),
                TimeoutError: () => Effect.fail(SyncNetworkError.make({ provider: this.provider, message: 'Network error' }))
            })
        );
    }

    protected onResponseHeaders(_headers: Headers.Headers, _endpoint: string): void {
        return void 0;
    }

    protected classifyApiError(
        status: number,
        message: string,
        apiCode: string | number | undefined,
        _headers: Headers.Headers
    ): SyncError {
        const { provider } = this;

        switch (status) {
            case HTTP_STATUS_UNAUTHORIZED:
            case HTTP_STATUS_FORBIDDEN:
                return SyncUnauthorizedError.make({ provider, message });
            case HTTP_STATUS_TOO_MANY_REQUESTS:
                return SyncRateLimitedError.make({ provider, message });
            case HTTP_STATUS_BAD_REQUEST:
                return SyncInvalidResponseError.make({ provider, message, apiCode });
            default:
                return SyncNetworkError.make({ provider, message });
        }
    }
}
