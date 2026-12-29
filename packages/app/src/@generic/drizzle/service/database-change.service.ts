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
        const staleTableNames = new Set<string>();
        const backgroundRefreshGap = Duration.seconds(1);
        let openTransactionCount = 0;
        let hasUserChange = false;
        let isFlushScheduled = false;
        let missedFlushCount = 0;
        let isCoolingDown = false;
        const flushHandle = yield* FiberHandle.make();
        const cooldownHandle = yield* FiberHandle.make();
        const idleHandle = yield* FiberHandle.make();
        const runFlush = yield* FiberHandle.runtime(flushHandle)();
        const runCooldown = yield* FiberHandle.runtime(cooldownHandle)();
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

        const refresh = (isCooldownOver: boolean): void => {
            isCoolingDown &&= !isCooldownOver;

            if (isCoolingDown || openTransactionCount > 0 || changedTableNames.size > 0 || staleTableNames.size === 0) {
                return;
            }

            const tableNames = [...staleTableNames];
            staleTableNames.clear();
            isCoolingDown = true;
            runCooldown(
                Effect.andThen(
                    Effect.sleep(backgroundRefreshGap),
                    Effect.sync(() => {
                        refresh(true);
                    })
                )
            );
            reactivity.invalidateUnsafe(tableNames);
        };

        const flush = (): void => {
            isFlushScheduled = false;

            if (openTransactionCount > 0) {
                missedFlushCount += 1;

                return;
            }

            missedFlushCount = 0;

            if (changedTableNames.size === 0) {
                return;
            }

            const tableNames = [...changedTableNames];
            const isUserFlush = hasUserChange;
            tableNames.forEach(tableName => staleTableNames.add(tableName));
            changedTableNames.clear();
            deletedTableNames.clear();
            hasUserChange = false;
            PubSub.publishUnsafe(changes, tableNames);
            refresh(isUserFlush);
            isCoolingDown &&= !isUserFlush;
        };

        const scheduleFlush = (): void => {
            if (openTransactionCount > 0) {
                return;
            }

            if (missedFlushCount > 1 && !isCoolingDown) {
                flush();

                return;
            }

            refresh(false);

            if (!isFlushScheduled && changedTableNames.size > 0) {
                isFlushScheduled = true;
                runFlush(Effect.andThen(Effect.sleep(Duration.millis(50)), Effect.sync(flush)));
            }
        };

        return {
            changes: Stream.fromPubSub(changes),
            discardPending: Effect.sync(() => {
                changedTableNames.clear();
                deletedTableNames.clear();
                staleTableNames.clear();
                hasUserChange = false;
                isFlushScheduled = false;
                missedFlushCount = 0;
                isCoolingDown = false;
            }).pipe(Effect.andThen(FiberHandle.clear(flushHandle)), Effect.andThen(FiberHandle.clear(cooldownHandle))),
            refreshWhenIdle: (activeWorkCount: Stream.Stream<number>) =>
                activeWorkCount.pipe(
                    Stream.debounce(Duration.millis(100)),
                    Stream.filter(count => count === 0),
                    Stream.runForEach(() =>
                        Effect.sync(() => {
                            refresh(true);
                        })
                    ),
                    FiberHandle.run(idleHandle, { onlyIfMissing: true })
                ),
            record: (mutation: DbMutationInterface, isConnectionClosed: () => boolean = () => false) =>
                Effect.map(DatabaseChangeService.IsBackgroundWrite, isBackgroundWrite => {
                    if (isConnectionClosed()) {
                        return;
                    }

                    hasUserChange ||= !isBackgroundWrite;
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
    static readonly IsBackgroundWrite = Context.Reference<boolean>('@budgie/app/DatabaseChangeService/IsBackgroundWrite', {
        defaultValue: () => false
    });

    static readonly layer = Layer.effect(DatabaseChangeService, DatabaseChangeService.make);
}
