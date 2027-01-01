/* oxlint-disable lingui/no-unlocalized-strings */
import { Db, makeEffectSqliteClientDatabase, SettingsCreateEntityInterface, SettingsRepository } from '@budgie/contracts';
import { withReplicas } from 'drizzle-orm/sqlite-core/effect';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import { identity } from 'effect/Function';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as Schema from 'effect/Schema';
import * as Semaphore from 'effect/Semaphore';
import { File } from 'expo-file-system';

import { isDefined } from '@rnw-community/shared';

import { DATABASE_DIRECTORY } from '../constant/database-directory.constant';
import { DATABASE_LOCATION } from '../constant/database-location.constant';
import { DB_NAME } from '../constant/db-name.constant';
import { REPLACED_DATABASE_PREFIX } from '../constant/replaced-database-prefix.constant';
import { DatabaseLifecycleOperationEnum } from '../enum/database-lifecycle-operation.enum';
import { deleteDatabaseFiles } from '../utils/delete-database-files.util';
import { openSqliteClient } from '../utils/open-sqlite-client.util';
import { persistDatabaseKey } from '../utils/persist-database-key.util';
import { readDatabaseKey } from '../utils/read-database-key.util';
import { readLastMigrationCreatedAt } from '../utils/read-last-migration-created-at.util';
import { replaceDatabaseFiles } from '../utils/replace-database-files.util';
import { verifyBackupVersion } from '../utils/verify-backup-version.util';
import { verifyStagedDatabase } from '../utils/verify-staged-database.util';

import { DatabaseLifecycleService } from './database-lifecycle.service';
import { DatabaseSwapService } from './database-swap.service';
import { RekeyParamsInterface } from './interface/rekey-params.interface';
import { TranscodeTargetInterface } from './interface/transcode-target.interface';

export class DatabaseRekeyService extends Context.Service<DatabaseRekeyService>()('@budgie/app/DatabaseRekeyService', {
    make: Effect.gen(function* () {
        const databaseLifecycleService = yield* DatabaseLifecycleService;
        const databaseSwapService = yield* DatabaseSwapService;
        const settingsRepository = yield* SettingsRepository;
        const reactivity = yield* Reactivity.Reactivity;
        const copySemaphore = yield* Semaphore.make(1);

        const RandomKeyRowsSchema = Schema.NonEmptyArray(Schema.Struct({ key: Schema.String }));
        const escapeSqlString = (value: string): string => value.replaceAll("'", "''");
        const tempDatabaseName = 'auth-migration.db';
        const tempDatabaseUri = new File(DATABASE_DIRECTORY, tempDatabaseName).uri;

        const exportEncryptedCopy = Effect.fn('DatabaseRekeyService.exportEncryptedCopy')(
            function* (destinationPath: string, key: string | null, scrubStatements: readonly string[] = []) {
                const { $client: client } = yield* Db;

                yield* client.unsafe('PRAGMA wal_checkpoint(FULL)').raw;
                yield* Effect.acquireUseRelease(
                    client.unsafe(`ATTACH DATABASE '${escapeSqlString(destinationPath)}' AS migrated KEY '${escapeSqlString(key ?? '')}'`)
                        .raw,
                    () =>
                        client
                            .unsafe('PRAGMA migrated.journal_mode = DELETE')
                            .raw.pipe(
                                Effect.andThen(client.unsafe(`SELECT sqlcipher_export('migrated')`).raw),
                                Effect.andThen(
                                    Effect.forEach(scrubStatements, statement => client.unsafe(statement).raw, { discard: true })
                                )
                            ),
                    () => Effect.ignore(client.unsafe('DETACH DATABASE migrated').raw)
                );
            },
            effect => copySemaphore.withPermit(effect)
        );

        const generateKey = Effect.fn('DatabaseRekeyService.generateKey')(function* () {
            const { $client: client } = yield* Db;
            const rows = yield* client.unsafe('SELECT lower(hex(randomblob(32))) AS key');
            const [row] = yield* Schema.decodeUnknownEffect(RandomKeyRowsSchema)(rows);

            return row.key;
        });

        const updateMigratedDatabaseSettings = Effect.fn('DatabaseRekeyService.updateMigratedDatabaseSettings')(function* (
            databaseName: string,
            nextKey: string | null,
            nextSettings: Partial<SettingsCreateEntityInterface>
        ) {
            const client = yield* openSqliteClient(databaseName, nextKey).pipe(Effect.provideService(Reactivity.Reactivity, reactivity));
            const database = yield* makeEffectSqliteClientDatabase(client, { runQuery: identity });

            yield* settingsRepository.update(nextSettings).pipe(Effect.provideService(Db, withReplicas(database, [database])));
        }, Effect.scoped);

        const prepare = Effect.fn('DatabaseRekeyService.prepare')(function* (params: RekeyParamsInterface) {
            deleteDatabaseFiles(tempDatabaseUri);
            yield* exportEncryptedCopy(`${DATABASE_LOCATION}/${tempDatabaseName}`, params.nextKey);

            if (isDefined(params.nextSettings)) {
                yield* updateMigratedDatabaseSettings(tempDatabaseName, params.nextKey, params.nextSettings);
            }

            yield* verifyStagedDatabase(tempDatabaseName, params.nextKey, DatabaseLifecycleOperationEnum.REKEY).pipe(
                Effect.provideService(Reactivity.Reactivity, reactivity)
            );
        });

        const commit = Effect.fn('DatabaseRekeyService.commit')(function* (
            nextKey: string | null,
            onCommit: Effect.Effect<void>,
            rollback: Effect.Effect<void>
        ) {
            const backupName = `${REPLACED_DATABASE_PREFIX}${yield* Clock.currentTimeMillis}`;
            const swap = { key: nextKey, backupName, isImport: false };

            yield* replaceDatabaseFiles(tempDatabaseUri, new File(DATABASE_DIRECTORY, backupName).uri, {
                begin: databaseSwapService.begin(swap).pipe(Effect.andThen(databaseLifecycleService.close())),
                commit: onCommit,
                rollback,
                cleanup: databaseSwapService.cleanup(swap),
                end: databaseSwapService.end
            });
            yield* Effect.sync(() => {
                deleteDatabaseFiles(new File(DATABASE_DIRECTORY, `${DB_NAME}.bak`).uri);
            }).pipe(Effect.catchDefect(() => Effect.void));
        }, Effect.uninterruptible);

        const exportFromDatabaseFile = Effect.fn('DatabaseRekeyService.exportFromDatabaseFile')(function* (
            sourceName: string,
            sourceKey: string,
            targetName: string,
            targetKey: string | null
        ) {
            const sourceClient = yield* openSqliteClient(sourceName, sourceKey).pipe(
                Effect.provideService(Reactivity.Reactivity, reactivity)
            );

            yield* Effect.flatMap(readLastMigrationCreatedAt(sourceClient), verifyBackupVersion);

            const sourceDatabase = yield* makeEffectSqliteClientDatabase(sourceClient, { runQuery: identity });

            yield* exportEncryptedCopy(`${DATABASE_LOCATION}/${targetName}`, targetKey).pipe(
                Effect.provideService(Db, withReplicas(sourceDatabase, [sourceDatabase]))
            );
        }, Effect.scoped);

        return {
            exportEncryptedCopy,
            generateKey,
            transcodeDatabaseFile: Effect.fn('DatabaseRekeyService.transcodeDatabaseFile')(function* (
                sourceName: string,
                sourceKey: string,
                targetName: string,
                target: TranscodeTargetInterface
            ) {
                deleteDatabaseFiles(new File(DATABASE_DIRECTORY, targetName).uri);
                yield* exportFromDatabaseFile(sourceName, sourceKey, targetName, target.key);
                yield* updateMigratedDatabaseSettings(targetName, target.key, target.settings);
            }),
            rekey: Effect.fn('DatabaseRekeyService.rekey')(function* (params: RekeyParamsInterface, onCommit: Effect.Effect<void>) {
                yield* databaseSwapService.ensureIdle;
                const previousKey = yield* readDatabaseKey;

                yield* prepare(params).pipe(
                    Effect.andThen(commit(params.nextKey, onCommit, persistDatabaseKey(previousKey))),
                    Effect.ensuring(
                        Effect.sync(() => {
                            deleteDatabaseFiles(tempDatabaseUri);
                        })
                    )
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(DatabaseRekeyService, DatabaseRekeyService.make).pipe(
        Layer.provide([DatabaseLifecycleService.layer, DatabaseSwapService.layer, SettingsRepository.layer])
    );
}
