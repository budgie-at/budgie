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

    static readonly isInTransaction: Effect.Effect<boolean, never, Db> = Effect.suspend(() =>
        Db.use(db => Effect.map(Effect.serviceOption(db.$client.transactionService), Option.isSome))
    );

    private static replicaCursor = 0;

    static query<A, E>(run: (db: DB) => Effect.Effect<A, E>): Effect.Effect<A, DbError, Db> {
        return Db.use(db => run(db).pipe(Effect.mapError(cause => DbError.make({ cause }))));
    }

    static unsafeRead<A extends object>(sql: string, params?: ReadonlyArray<unknown>): Effect.Effect<ReadonlyArray<A>, DbError, Db> {
        return Db.use(db => {
            const target = isNotEmptyArray(db.$replicas) ? Db.pickReplica(db.$replicas) : db.$primary;

            return target.$runQuery(target.$client.unsafe<A>(sql, params)).pipe(Effect.mapError(cause => DbError.make({ cause })));
        });
    }

    static mutation<A, E, R>(mutation: DbMutationInterface, effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R | Db> {
        return Effect.ensuring(
            effect,
            Db.use(db => db.$onMutate(mutation))
        );
    }

    static transaction<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E | DbError, R | Db> {
        return Effect.gen(function* () {
            if (yield* Db.isInTransaction) {
                return yield* effect;
            }

            const db = yield* Db;
            const transactionBoundary = yield* Db.TransactionBoundary;

            return yield* transactionBoundary(
                db.$client
                    .withTransaction(Effect.provideService(effect, Db, withReplicas(db.$primary, [db.$primary])))
                    .pipe(Effect.catchTag('SqlError', cause => Effect.fail(DbError.make({ cause }))))
            );
        });
    }

    private static pickReplica(replicas: readonly DB['$primary'][]): DB['$primary'] {
        const index = Db.replicaCursor % replicas.length;
        Db.replicaCursor = (index + 1) % replicas.length;

        return replicas[index];
    }
}
