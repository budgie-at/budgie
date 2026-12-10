import { Db } from '@budgie/contracts';
import * as schema from '@budgie/contracts/schema';
import { getTableName } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import * as Context from 'effect/Context';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as FiberHandle from 'effect/FiberHandle';
import * as Layer from 'effect/Layer';
import * as PubSub from 'effect/PubSub';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as Stream from 'effect/Stream';

import { isDefined } from '@rnw-community/shared';

import type { DbMutationInterface } from '@budgie/contracts';

export class DatabaseChangeService extends Context.Service<DatabaseChangeService>()('@budgie/app/DatabaseChangeService', {
    make: Effect.gen(function* () {
        const reactivity = yield* Reactivity.Reactivity;
        const changes = yield* PubSub.unbounded<ReadonlyArray<string>>();
        const changedTableNames = new Set<string>();
        const deletedTableNames = new Set<string>();
        let openTransactionCount = 0;
        const fiberHandle = yield* FiberHandle.make();
        const runFlush = yield* FiberHandle.runtime(fiberHandle)();
        let deleteDependents: Map<string, string[]> | null = null;

        const getDeleteDependents = (): Map<string, string[]> => {
            if (isDefined(deleteDependents)) {
                return deleteDependents;
            }

            const dependents = new Map<string, string[]>();

            Object.values(schema).forEach(table => {
                getTableConfig(table)
                    .foreignKeys.filter(foreignKey => foreignKey.onDelete === 'cascade' || foreignKey.onDelete === 'set null')
                    .forEach(foreignKey => {
                        const parentTableName = getTableName(foreignKey.reference().foreignTable);

                        dependents.set(parentTableName, [...(dependents.get(parentTableName) ?? []), getTableName(table)]);
                    });
            });

            deleteDependents = dependents;

            return dependents;
        };

        const addChangedTable = (tableName: string, isDelete: boolean): void => {
            changedTableNames.add(tableName);

            if (!isDelete || deletedTableNames.has(tableName)) {
                return;
            }

            deletedTableNames.add(tableName);
            getDeleteDependents()
                .get(tableName)
                ?.forEach(dependentTableName => {
                    addChangedTable(dependentTableName, isDelete);
                });
        };

        const flush = Effect.suspend(() => {
            if (openTransactionCount > 0 || changedTableNames.size === 0) {
                return Effect.void;
            }

            const tableNames = [...changedTableNames];
            changedTableNames.clear();
            deletedTableNames.clear();

            return Effect.andThen(reactivity.invalidate(tableNames), PubSub.publish(changes, tableNames));
        });

        const scheduleFlush = (): void => {
            if (openTransactionCount === 0 && changedTableNames.size > 0) {
                runFlush(Effect.andThen(Effect.sleep(Duration.millis(50)), flush), { onlyIfMissing: true });
            }
        };

        return {
            changes: Stream.fromPubSub(changes),
            record: (mutation: DbMutationInterface) =>
                Effect.sync(() => {
                    mutation.tables.forEach(tableName => {
                        addChangedTable(tableName, mutation.type === 'delete');
                    });
                    scheduleFlush();
                }),
            transactionBoundary: Db.TransactionBoundary.of(effect =>
                Effect.acquireUseRelease(
                    Effect.sync(() => {
                        openTransactionCount += 1;
                    }),
                    () => effect,
                    () =>
                        Effect.sync(() => {
                            openTransactionCount -= 1;
                            scheduleFlush();
                        })
                )
            )
        };
    })
}) {
    static readonly layer = Layer.effect(DatabaseChangeService, DatabaseChangeService.make);
}
