import { Db, makeEffectSqliteClientDatabase } from '@budgie/contracts';
import { withReplicas } from 'drizzle-orm/sqlite-core/effect';
import * as Effect from 'effect/Effect';
import { identity } from 'effect/Function';
import * as Layer from 'effect/Layer';

import { makeInertSqlClient } from './inert-sql-client';

export const makeRecordingDatabase = Effect.gen(function* () {
    const statements: string[] = [];
    const client = yield* makeInertSqlClient(sql => {
        statements.push(sql);
    });
    const database = yield* makeEffectSqliteClientDatabase(client, { runQuery: identity });

    return { client, statements, layer: Layer.succeed(Db, withReplicas(database, [database])) };
});
