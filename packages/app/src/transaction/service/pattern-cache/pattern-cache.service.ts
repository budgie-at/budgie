import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';

import { isDefined } from '@rnw-community/shared';

import { DatabaseChangeService } from '../../../@generic/drizzle/service/database-change.service';

import type { Db, DbError, RepeatedTransactionPatternInterface } from '@budgie/contracts';

interface CacheEntryInterface<T> {
    readonly value: T;
    readonly storedAt: number;
}

type PatternComputeType = Effect.Effect<RepeatedTransactionPatternInterface[], DbError, Db>;

export class PatternCacheService extends Context.Service<PatternCacheService>()('@budgie/app/PatternCacheService', {
    make: Effect.gen(function* () {
        const databaseChangeService = yield* DatabaseChangeService;
        const capacity = 40;
        const ttlMs = 30_000;
        const trackedTables = new Set(['transactions', 'transaction_entries', 'transaction_tags']);
        const entries = new Map<string, CacheEntryInterface<RepeatedTransactionPatternInterface[]>>();

        const invalidate = () => {
            entries.clear();
        };

        yield* databaseChangeService.changes.pipe(
            Stream.filter(changedTables => changedTables.some(table => trackedTables.has(table))),
            Stream.runForEach(() => Effect.sync(invalidate)),
            Effect.forkScoped({ startImmediately: true })
        );

        return {
            invalidate,
            memoize: Effect.fn('PatternCacheService.memoize')(function* (key: string, compute: PatternComputeType) {
                const existing = entries.get(key);
                const now = yield* Clock.currentTimeMillis;

                if (isDefined(existing) && now - existing.storedAt < ttlMs) {
                    entries.delete(key);
                    entries.set(key, existing);

                    return existing.value;
                }

                const value = yield* compute;
                entries.set(key, { value, storedAt: now });

                if (entries.size > capacity) {
                    const oldest = entries.keys().next().value;

                    if (isDefined(oldest)) {
                        entries.delete(oldest);
                    }
                }

                return value;
            })
        };
    })
}) {
    static readonly layer = Layer.effect(PatternCacheService, PatternCacheService.make).pipe(Layer.provide(DatabaseChangeService.layer));
}
