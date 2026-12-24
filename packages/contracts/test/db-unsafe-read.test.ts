import { describe, expect, it } from '@effect/vitest';
import { withReplicas } from 'drizzle-orm/sqlite-core/effect';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as Semaphore from 'effect/Semaphore';
import * as SqlClient from 'effect/sql/SqlClient';
import { SqlError, UnknownError } from 'effect/sql/SqlError';
import * as Statement from 'effect/sql/Statement';
import * as Stream from 'effect/Stream';

import { makeEffectSqliteClientDatabase } from '../src/@generic/drizzle/effect-sqlite-client.driver';
import { DbError } from '../src/@generic/error/db.error';
import { Db } from '../src/@generic/service/db.service';

import type { Connection } from 'effect/sql/SqlConnection';

const makeStubSqlClient = (label: string, log: string[], shouldFail = false) =>
    Effect.gen(function* () {
        const executeStatement = (sql: string) => {
            log.push(`${label}:${sql}`);

            if (shouldFail) {
                return Effect.fail(SqlError.make({ reason: UnknownError.make({ cause: new Error(`${label} failed`), message: 'fail' }) }));
            }

            return Effect.succeed([{ source: label }]);
        };
        const connection: Connection = {
            execute: sql => executeStatement(sql),
            executeRaw: sql => executeStatement(sql),
            executeStream: () => Stream.empty,
            executeValues: () => Effect.succeed([]),
            executeValuesUnprepared: () => Effect.succeed([]),
            executeUnprepared: sql => executeStatement(sql)
        };
        const acquirers = SqlClient.makeSqliteAcquirers({
            connection: Effect.succeed(connection),
            semaphore: yield* Semaphore.make(1)
        });

        return yield* SqlClient.make({
            ...acquirers,
            compiler: Statement.makeCompilerSqlite(),
            driver: 'stub-sqlite',
            spanAttributes: []
        });
    });

const makeReplicaDbLayer = (log: string[], failReplicas = false) =>
    Layer.effect(
        Db,
        Effect.gen(function* () {
            const trackRunQuery =
                (name: string) =>
                <A, E>(query: Effect.Effect<A, E>) =>
                    Effect.suspend(() => {
                        log.push(`runQuery:${name}`);

                        return query;
                    });
            const primary = yield* makeEffectSqliteClientDatabase(yield* makeStubSqlClient('primary', log), {
                runQuery: trackRunQuery('primary')
            });
            const replicaA = yield* makeEffectSqliteClientDatabase(yield* makeStubSqlClient('replicaA', log, failReplicas), {
                runQuery: trackRunQuery('replicaA')
            });
            const replicaB = yield* makeEffectSqliteClientDatabase(yield* makeStubSqlClient('replicaB', log, failReplicas), {
                runQuery: trackRunQuery('replicaB')
            });

            return withReplicas(primary, [replicaA, replicaB]);
        })
    ).pipe(Layer.provide(Reactivity.layer));

describe('Db.unsafeRead', () => {
    it.effect('routes reads round-robin across replicas and applies replica runQuery outside Db.transaction', () => {
        const log: string[] = [];

        return Effect.gen(function* () {
            const first = yield* Db.unsafeRead<{ readonly source: string }>('SELECT 1', [10]);
            const second = yield* Db.unsafeRead<{ readonly source: string }>('SELECT 2', [20]);

            expect([first[0]?.source, second[0]?.source].sort()).toEqual(['replicaA', 'replicaB']);
            expect(log.some(entry => entry.startsWith('primary:'))).toBe(false);
            expect(log.filter(entry => entry.startsWith('runQuery:replica'))).toHaveLength(2);
            expect(log).toContain(`${first[0]?.source}:SELECT 1`);
            expect(log).toContain(`${second[0]?.source}:SELECT 2`);
        }).pipe(Effect.provide(makeReplicaDbLayer(log)));
    });

    it.effect('routes reads to primary inside Db.transaction', () => {
        const log: string[] = [];

        return Effect.gen(function* () {
            const rows = yield* Db.transaction(Db.unsafeRead<{ readonly source: string }>('SELECT 42'));

            expect(rows).toEqual([{ source: 'primary' }]);
            expect(log).toContain('runQuery:primary');
            expect(log).toContain('primary:SELECT 42');
            expect(log.some(entry => entry.includes('replica'))).toBe(false);
        }).pipe(Effect.provide(makeReplicaDbLayer(log)));
    });

    it.effect('wraps SqlError failures in DbError', () => {
        const log: string[] = [];

        return Effect.gen(function* () {
            const error = yield* Effect.flip(Db.unsafeRead<{ readonly source: string }>('SELECT 99'));

            expect(error).toBeInstanceOf(DbError);
        }).pipe(Effect.provide(makeReplicaDbLayer(log, true)));
    });
});
