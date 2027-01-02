import { sql } from 'drizzle-orm';
import { withReplicas } from 'drizzle-orm/sqlite-core/effect';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { isNotEmptyArray } from '@rnw-community/shared';

import { DbError } from '../error/db.error';

import type { DbMutationInterface } from '../interface/db-mutation.interface';
import type { DB } from '../type/db.type';
import type { TransactionBoundaryType } from '../type/transaction-boundary.type';

/** @effect-leakable-service */
export class Db extends Context.Service<Db, DB>()('@budgie/contracts/Db') {
    static readonly TransactionBoundary = Context.Reference<TransactionBoundaryType>('@budgie/contracts/Db/TransactionBoundary', {
        defaultValue: () => effect => effect
    });

    static readonly totalChanges = Db.query(db =>
        db.get<{ readonly totalChanges: number }>(sql`SELECT total_changes() AS totalChanges`).pipe(Effect.map(row => row.totalChanges))
    );

    private static replicaCursor = 0;

    static query<A, E>(run: (db: DB) => Effect.Effect<A, E>): Effect.Effect<A, DbError, Db> {
        return Db.use(db => run(db).pipe(Effect.mapError(cause => DbError.make({ cause }))));
    }

    static unsafeRead<A extends object>(sql: string, params?: ReadonlyArray<unknown>): Effect.Effect<ReadonlyArray<A>, DbError, Db> {
        return Db.use(db => {
            const target = Db.readConnection(db);

            return target.$runQuery(target.$client.unsafe<A>(sql, params)).pipe(Effect.mapError(cause => DbError.make({ cause })));
        });
    }

    static mutation<A, E, R>(mutation: DbMutationInterface, effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R | Db> {
        return Effect.ensuring(
            effect,
            Db.use(db => db.$onMutate(mutation))
        );
    }

    static readTransaction<A, E>(effect: Effect.Effect<A, E, Db>): Effect.Effect<A, E | DbError, Db> {
        return Db.use(db => {
            const reader = Db.readConnection(db);
            const read = Effect.provideService(effect, Db, withReplicas(reader, [reader]));

            return reader
                .$runQuery(reader.$client.withTransaction(read))
                .pipe(Effect.catchTag('SqlError', cause => Effect.fail(DbError.make({ cause }))));
        });
    }

    static transaction<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E | DbError, R | Db> {
        return Effect.gen(function* () {
            const db = yield* Db;

            const transactionServiceOption = yield* Effect.serviceOption(db.$client.transactionService);
            if (Option.isSome(transactionServiceOption)) {
                return yield* effect;
            }

            const transactionBoundary = yield* Db.TransactionBoundary;

            return yield* transactionBoundary(
                db.$client
                    .withTransaction(Effect.provideService(effect, Db, withReplicas(db.$primary, [db.$primary])))
                    .pipe(Effect.catchTag('SqlError', cause => Effect.fail(DbError.make({ cause }))))
            );
        });
    }

    static afterCommit<R>(effect: Effect.Effect<void, never, R>): Effect.Effect<void, never, R | Db> {
        return Db.use(db => db.$client.afterCommit(effect));
    }

    private static readConnection({ $replicas: replicas, $primary }: DB): DB['$primary'] {
        if (!isNotEmptyArray(replicas)) {
            return $primary;
        }

        const index = Db.replicaCursor % replicas.length;
        Db.replicaCursor = (index + 1) % replicas.length;

        return replicas[index];
    }
}
