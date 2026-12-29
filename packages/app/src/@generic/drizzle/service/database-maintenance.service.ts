/* oxlint-disable lingui/no-unlocalized-strings */
import { Db, logAndContinue, SyncRecordRepository, YIELD_TO_UI } from '@budgie/contracts';
import * as SqliteClient from '@effect/sql-sqlite-react-native/SqliteClient';
import * as Cause from 'effect/Cause';
import * as Context from 'effect/Context';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as FiberMap from 'effect/FiberMap';
import * as Latch from 'effect/Latch';
import * as Layer from 'effect/Layer';
import * as Schedule from 'effect/Schedule';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';

import { isDefined } from '@rnw-community/shared';

import { Workload } from '../../service/workload.service';

export class DatabaseMaintenanceService extends Context.Service<DatabaseMaintenanceService>()('@budgie/app/DatabaseMaintenanceService', {
    make: Effect.gen(function* () {
        const syncRecordRepository = yield* SyncRecordRepository;
        const workload = yield* Workload;
        const vectorTableNames = ['comment_embedding_vec', 'merchant_embedding_vec'];
        const vectorChunkSize = 1024;
        const minFreelistPages = 1024;
        const minFreelistRatio = 10;
        const statisticsRefreshDebounce = Duration.seconds(5);
        const hasNewTransactions = yield* Latch.make();
        const readerResets = yield* FiberMap.make<number>();
        const CountRowsSchema = Schema.Array(Schema.Struct({ count: Schema.Finite }));

        const readCount = Effect.fnUntraced(function* (query: string) {
            const { $primary } = yield* Db;
            const rows = yield* $primary.$client.unsafe(query);
            const [first] = yield* Schema.decodeUnknownEffect(CountRowsSchema)(rows);

            return first.count;
        });

        const withFileTempStore = Effect.fnUntraced(function* <A, E, R>(effect: Effect.Effect<A, E, R>) {
            const { $primary } = yield* Db;
            const client = $primary.$client;

            yield* client.unsafe('PRAGMA temp_store = FILE').raw;

            return yield* effect.pipe(Effect.ensuring(Effect.ignore(client.unsafe('PRAGMA temp_store = MEMORY').raw)));
        });

        const compactVectorTable = Effect.fn('DatabaseMaintenanceService.compactVectorTable')(function* (tableName: string) {
            const { $primary } = yield* Db;
            const client = $primary.$client;
            const rowCount = yield* readCount(`SELECT count(*) AS count FROM ${tableName}_rowids`);
            const chunkCount = yield* readCount(`SELECT count(*) AS count FROM ${tableName}_chunks`);

            if (chunkCount <= Math.ceil(rowCount / vectorChunkSize)) {
                return;
            }

            yield* client.withTransaction(
                Effect.gen(function* () {
                    yield* client.unsafe(`CREATE TEMP TABLE ${tableName}_keep AS SELECT rowid AS id, embedding FROM ${tableName}`).raw;
                    yield* client.unsafe(`DROP TABLE ${tableName}`).raw;
                    yield* client.unsafe(`CREATE VIRTUAL TABLE ${tableName} USING vec0(embedding float[768])`).raw;
                    yield* client.unsafe(`INSERT INTO ${tableName}(rowid, embedding) SELECT id, embedding FROM ${tableName}_keep`).raw;
                    yield* client.unsafe(`DROP TABLE ${tableName}_keep`).raw;
                })
            );
        });

        const vacuumWhenFragmented = Effect.fn('DatabaseMaintenanceService.vacuumWhenFragmented')(function* () {
            const { $primary } = yield* Db;
            const pageCount = yield* readCount('SELECT page_count AS count FROM pragma_page_count');
            const freelistCount = yield* readCount('SELECT freelist_count AS count FROM pragma_freelist_count');

            if (freelistCount < minFreelistPages || freelistCount * minFreelistRatio < pageCount) {
                return;
            }

            yield* $primary.$client.unsafe('VACUUM').raw;
            yield* $primary.$client.unsafe('PRAGMA wal_checkpoint(TRUNCATE)').raw;
        });

        const refreshStatistics = Effect.fn('DatabaseMaintenanceService.refreshStatistics')(function* () {
            const { $primary, $replicas } = yield* Db;

            yield* hasNewTransactions.close;
            yield* $primary.$client.unsafe('PRAGMA optimize').raw.pipe(Effect.onError(() => hasNewTransactions.open));
            yield* Effect.forEach(
                $replicas,
                ({ $client }, index) =>
                    FiberMap.run(readerResets, index, logAndContinue($client.unsafe('PRAGMA writable_schema = RESET').raw)),
                { discard: true }
            );
        }, SqliteClient.withAsyncQuery);

        return {
            compact: Effect.fn('DatabaseMaintenanceService.compact')(function* () {
                yield* logAndContinue(refreshStatistics());

                const vectorExit = yield* Effect.forEach(vectorTableNames, compactVectorTable, { discard: true }).pipe(
                    withFileTempStore,
                    Effect.exit
                );

                yield* withFileTempStore(vacuumWhenFragmented());
                yield* vectorExit;
            }, SqliteClient.withAsyncQuery),
            refreshStatisticsAfter: Effect.fn('DatabaseMaintenanceService.refreshStatisticsAfter')(function* (
                changes: Stream.Stream<ReadonlyArray<string>>
            ) {
                const staleStatistics = yield* Latch.make();
                const markStale = changes.pipe(
                    Stream.filter(tableNames => tableNames.includes('transactions') && tableNames.includes('transaction_entries')),
                    Stream.tap(() => hasNewTransactions.open),
                    Stream.debounce(statisticsRefreshDebounce),
                    Stream.runForEach(() => staleStatistics.open)
                );
                const refreshStale = staleStatistics.await.pipe(
                    Effect.andThen(workload.awaitBackgroundAllowed),
                    Effect.andThen(
                        workload.run(
                            Effect.andThen(
                                staleStatistics.close,
                                Effect.when(
                                    refreshStatistics(),
                                    Effect.sync(() => hasNewTransactions.isOpen())
                                )
                            )
                        )
                    ),
                    logAndContinue,
                    Effect.repeat(Schedule.spaced(statisticsRefreshDebounce))
                );

                yield* Effect.raceFirst(markStale, refreshStale);
            }),
            packSyncRecords: Effect.fn('DatabaseMaintenanceService.packSyncRecords')(function* () {
                let lastRowId: number | null = 0;

                while (isDefined(lastRowId)) {
                    const afterRowId: number = lastRowId;

                    yield* workload.awaitBackgroundAllowed;
                    lastRowId = yield* workload
                        .run(SqliteClient.withAsyncQuery(syncRecordRepository.packStoredChunk(afterRowId)))
                        .pipe(Effect.catchCauseIf(Cause.hasInterruptsOnly, () => Effect.succeed(afterRowId)));
                    yield* YIELD_TO_UI;
                }
            })
        };
    })
}) {
    static readonly layer = Layer.effect(DatabaseMaintenanceService, DatabaseMaintenanceService.make).pipe(
        Layer.provide(SyncRecordRepository.layer)
    );
}
