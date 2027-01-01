import { CloudSyncStateStore } from '@budgie/cloud-sync';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Reactivity from 'effect/reactivity/Reactivity';
import { File } from 'expo-file-system';

import { isNotEmptyArray } from '@rnw-community/shared';

import { DATABASE_DIRECTORY } from '../../@generic/drizzle/constant/database-directory.constant';
import { REPLACED_DATABASE_PREFIX } from '../../@generic/drizzle/constant/replaced-database-prefix.constant';
import { DatabaseLifecycleOperationEnum } from '../../@generic/drizzle/enum/database-lifecycle-operation.enum';
import { DatabaseLifecycleService } from '../../@generic/drizzle/service/database-lifecycle.service';
import { DatabaseSwapService } from '../../@generic/drizzle/service/database-swap.service';
import { openSqliteClient } from '../../@generic/drizzle/utils/open-sqlite-client.util';
import { readLastMigrationCreatedAt } from '../../@generic/drizzle/utils/read-last-migration-created-at.util';
import { replaceDatabaseFiles } from '../../@generic/drizzle/utils/replace-database-files.util';
import { stageBackupFile } from '../../@generic/drizzle/utils/stage-backup-file.util';
import { verifyBackupVersion } from '../../@generic/drizzle/utils/verify-backup-version.util';
import { verifyStagedDatabase } from '../../@generic/drizzle/utils/verify-staged-database.util';
import { reloadApp } from '../../@generic/utils/reload-app.util';
import { AiEmbeddingStatusService } from '../../ai/service/ai-embedding-status.service';
import { AiStorageReplacementService } from '../../ai/service/ai-storage-replacement.service';
import { AuthService } from '../../auth/service/auth.service';
import { cloudSyncStateStoreLayer } from '../../cloud-sync/layer/cloud-sync-state-store.layer';

import type { Db } from '@budgie/contracts';
import type { Scope } from 'effect/Scope';
import type { SqlError } from 'effect/sql/SqlError';

export class DatabaseImportService extends Context.Service<DatabaseImportService>()('@budgie/app/DatabaseImportService', {
    make: Effect.gen(function* () {
        const databaseLifecycleService = yield* DatabaseLifecycleService;
        const aiStorageReplacementService = yield* AiStorageReplacementService;
        const aiEmbeddingStatusService = yield* AiEmbeddingStatusService;
        const authService = yield* AuthService;
        const databaseSwapService = yield* DatabaseSwapService;
        const cloudSyncStateStore = yield* CloudSyncStateStore;
        const reactivity = yield* Reactivity.Reactivity;
        const probeDatabaseName = 'import-probe.db';
        const tempDatabaseName = 'import-temp.db';
        const tempPath = new File(DATABASE_DIRECTORY, tempDatabaseName).uri;

        const readProbeDatabase = Effect.fn('DatabaseImportService.readProbeDatabase')(function* (backupPin: string | null) {
            const probeClient = yield* openSqliteClient(probeDatabaseName, backupPin);

            const tables = yield* probeClient`SELECT name FROM sqlite_master`;

            if (!isNotEmptyArray(tables)) {
                return false;
            }

            yield* Effect.flatMap(readLastMigrationCreatedAt(probeClient), verifyBackupVersion);

            return true;
        }, Effect.scoped);

        const replaceDatabase = Effect.fn('DatabaseImportService.replaceDatabase')(function* (
            backupPin: string | null,
            rollback: Effect.Effect<void>
        ) {
            const backupName = `${REPLACED_DATABASE_PREFIX}${yield* Clock.currentTimeMillis}`;
            const swap = { key: backupPin, backupName, isImport: true };

            yield* aiStorageReplacementService.pauseLongLivedRuntime();
            yield* replaceDatabaseFiles(tempPath, new File(DATABASE_DIRECTORY, backupName).uri, {
                begin: databaseSwapService.begin(swap).pipe(Effect.andThen(databaseLifecycleService.close())),
                commit: databaseSwapService.commit(swap),
                rollback,
                cleanup: databaseSwapService.cleanup(swap),
                end: databaseSwapService.end
            });
        }, Effect.uninterruptible);

        const runImport = Effect.fn('DatabaseImportService.runImport')(function* (
            pickedUri: string,
            backupPin: string | null,
            beforeSwap: Effect.Effect<void, SqlError, Db | Scope>
        ) {
            yield* databaseSwapService.ensureIdle;
            yield* stageBackupFile(pickedUri, tempDatabaseName);
            yield* verifyStagedDatabase(tempDatabaseName, backupPin).pipe(Effect.provideService(Reactivity.Reactivity, reactivity));

            const previousPin = yield* authService.getPin();
            const previousState = yield* cloudSyncStateStore.read;

            yield* beforeSwap;
            yield* replaceDatabase(
                backupPin,
                cloudSyncStateStore.update(previousState).pipe(Effect.andThen(authService.persistPin(previousPin)))
            );
        }, Effect.scoped);

        return {
            importFromUri: Effect.fn('DatabaseImportService.importFromUri')(function* (
                sourceUri: string,
                backupPin: string | null,
                beforeSwap: Effect.Effect<void, SqlError, Db | Scope> = Effect.void
            ) {
                yield* databaseLifecycleService.run(
                    DatabaseLifecycleOperationEnum.IMPORT,
                    runImport(sourceUri, backupPin, beforeSwap).pipe(
                        Effect.andThen(aiEmbeddingStatusService.forgetModel),
                        Effect.andThen(reloadApp)
                    )
                );
            }),
            canOpenBackup: Effect.fn('DatabaseImportService.canOpenBackup')(function* (sourceUri: string, backupPin: string | null) {
                return yield* stageBackupFile(sourceUri, probeDatabaseName).pipe(
                    Effect.andThen(readProbeDatabase(backupPin)),
                    Effect.scoped,
                    Effect.catchTags({ DatabaseOpenError: () => Effect.succeed(false), SqlError: () => Effect.succeed(false) })
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(DatabaseImportService, DatabaseImportService.make).pipe(
        Layer.provide([
            DatabaseLifecycleService.layer,
            AiStorageReplacementService.layer,
            AiEmbeddingStatusService.layer,
            AuthService.layer,
            DatabaseSwapService.layer,
            cloudSyncStateStoreLayer
        ])
    );
}
