import { Db, makeEffectSqliteClientDatabase } from '@budgie/contracts';
import { withReplicas } from 'drizzle-orm/sqlite-core/effect';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as Semaphore from 'effect/Semaphore';
import * as SqlClient from 'effect/sql/SqlClient';
import * as Statement from 'effect/sql/Statement';
import * as Stream from 'effect/Stream';

import type * as SqlConnection from 'effect/sql/SqlConnection';

const noopRows = Effect.succeed([]);

const noopConnection: SqlConnection.Connection = {
    execute: () => noopRows,
    executeRaw: () => noopRows,
    executeStream: () => Stream.empty,
    executeValues: () => noopRows,
    executeValuesUnprepared: () => noopRows,
    executeUnprepared: () => noopRows
};

export const noopDbLayer = Layer.effect(
    Db,
    Effect.gen(function* () {
        const acquirers = SqlClient.makeSqliteAcquirers({
            connection: Effect.succeed(noopConnection),
            semaphore: yield* Semaphore.make(1)
        });
        const client = yield* SqlClient.make({
            ...acquirers,
            compiler: Statement.makeCompilerSqlite(),
            driver: 'budget-test-inert',
            spanAttributes: []
        });
        const database = yield* makeEffectSqliteClientDatabase(client, { runQuery: query => query });

        return withReplicas(database, [database]);
    })
).pipe(Layer.provide(Reactivity.layer));
