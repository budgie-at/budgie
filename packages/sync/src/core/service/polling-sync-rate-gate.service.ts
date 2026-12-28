import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { SyncWorkload } from '../port/sync-workload.port';

import type { Db, ExternalSourceEnum, SyncEntityInterface } from '@budgie/contracts';
import type * as HttpClient from 'effect/http/HttpClient';

const MAX_INLINE_WAIT_MS = 60_000;

export class PollingSyncRateGate extends Context.Service<PollingSyncRateGate>()('@budgie/sync/PollingSyncRateGate', {
    make: Effect.gen(function* () {
        const syncWorkload = yield* SyncWorkload;
        const nextRequestByToken = new Map<string, { readonly nextRequestAtMs: number; readonly rateLimitMs: number }>();
        const resolveNextRequestAtMs = (token: string, nowMs: number): number => {
            const nextRequest = nextRequestByToken.get(token);

            return isDefined(nextRequest) ? Math.min(nextRequest.nextRequestAtMs, nowMs + nextRequest.rateLimitMs) : 0;
        };
        let lastRequestReadyAtMs = 0;
        let backOffUntilMs = 0;

        return {
            pickNext: Effect.fn('PollingSyncRateGate.pickNext')(function* <E>(
                candidates: SyncEntityInterface[],
                resolveToken: (sync: SyncEntityInterface) => Effect.Effect<string | null, E, Db>,
                exhausted: Set<number>
            ) {
                const nowMs = yield* Clock.currentTimeMillis;
                let pendingSync: SyncEntityInterface | null = null;
                let earliestRequestAtMs = Number.POSITIVE_INFINITY;
                for (const sync of candidates) {
                    const token = yield* resolveToken(sync);
                    if (isDefined(token)) {
                        const resolvedAtMs = yield* Clock.currentTimeMillis;
                        const requestReadyAtMs = resolveNextRequestAtMs(token, resolvedAtMs);
                        const requestAtMs = Math.max(nowMs, requestReadyAtMs);
                        if (requestAtMs < earliestRequestAtMs) {
                            pendingSync = sync;
                            earliestRequestAtMs = requestAtMs;
                        }
                        if (requestAtMs === nowMs) {
                            break;
                        }
                    } else {
                        exhausted.add(sync.id);
                    }
                }

                return pendingSync;
            }),
            waitForRequest: Effect.fn('PollingSyncRateGate.waitForRequest')(function* (
                token: string,
                deadlineAtMs: number,
                deferCooldown: boolean
            ) {
                const nowMs = yield* Clock.currentTimeMillis;
                const nextRequestAtMs = resolveNextRequestAtMs(token, nowMs);
                if (nextRequestAtMs <= nowMs) {
                    return null;
                }

                if (deferCooldown || nextRequestAtMs >= deadlineAtMs || (yield* syncWorkload.hasQueuedWork)) {
                    return nextRequestAtMs;
                }

                const shouldYield = yield* Effect.timeoutOrElse(Effect.as(syncWorkload.awaitQueuedUserWork, true), {
                    duration: nextRequestAtMs - nowMs,
                    orElse: () => Effect.succeed(false)
                });

                return shouldYield ? nextRequestAtMs : null;
            }),
            recordCompletion: Effect.fn('PollingSyncRateGate.recordCompletion')(function* (token: string, rateLimitMs: number) {
                const nextRequestAtMs = (yield* Clock.currentTimeMillis) + rateLimitMs;
                nextRequestByToken.set(token, { nextRequestAtMs, rateLimitMs });
                lastRequestReadyAtMs = nextRequestAtMs;
            }),
            shouldYieldAfterBatch: Effect.fn('PollingSyncRateGate.shouldYieldAfterBatch')(function* (
                deadlineAtMs: number,
                rateLimitMs: number,
                deferCooldown: boolean
            ) {
                const nowMs = yield* Clock.currentTimeMillis;
                if (rateLimitMs > MAX_INLINE_WAIT_MS) {
                    backOffUntilMs = nowMs + rateLimitMs;
                    lastRequestReadyAtMs = backOffUntilMs;

                    return true;
                }

                if ((deferCooldown && rateLimitMs > 0) || (yield* syncWorkload.hasQueuedWork) || nowMs + rateLimitMs > deadlineAtMs) {
                    return true;
                }

                return yield* Effect.timeoutOrElse(Effect.as(syncWorkload.awaitQueuedUserWork, true), {
                    duration: rateLimitMs,
                    orElse: () => Effect.succeed(false)
                });
            }),
            scheduleContinuation: Effect.fn('PollingSyncRateGate.scheduleContinuation')(function* <E>(
                provider: ExternalSourceEnum,
                firstRequestAtMs: number,
                resume: Effect.Effect<number | null, E, Db | HttpClient.HttpClient>
            ) {
                const runWhenReady = Effect.gen(function* () {
                    let requestAtMs: number | null = firstRequestAtMs;
                    while (isDefined(requestAtMs)) {
                        yield* Effect.sleep(Math.max(0, requestAtMs - (yield* Clock.currentTimeMillis)));
                        requestAtMs = yield* syncWorkload.runScheduled(
                            Effect.flatMap(syncWorkload.hasQueuedUserWork, queued => (queued ? Clock.currentTimeMillis : resume))
                        );
                    }
                });

                yield* syncWorkload.schedule(`sync:${provider}`, runWhenReady.pipe(Effect.ignoreCause({ log: true })));
            }),
            lastRequestReadyAtMs: Effect.sync(() => lastRequestReadyAtMs),
            isBackedOff: (nowMs: number) => nowMs < backOffUntilMs
        };
    })
}) {}
