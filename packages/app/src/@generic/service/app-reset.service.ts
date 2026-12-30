import { CloudSyncStateStore } from '@budgie/cloud-sync';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import { Directory, File, Paths } from 'expo-file-system';

import { isDefined } from '@rnw-community/shared';

import { AiModelResidencyService } from '../../ai/service/ai-model-residency.service';
import { AiStorageReplacementService } from '../../ai/service/ai-storage-replacement.service';
import { AuthService } from '../../auth/service/auth.service';
import { SWITCH_SAFETY_FILE } from '../../cloud-backup/constant/restore-safety-files.constant';
import { cloudSyncStateStoreLayer } from '../../cloud-sync/layer/cloud-sync-state-store.layer';
import { SiriCatalogService } from '../../siri/service/siri-catalog.service';
import { EnableBankingSecureStore } from '../../sync/service/enable-banking-secure-store.service';
import { PatternCacheService } from '../../transaction/service/pattern-cache/pattern-cache.service';
import { DATABASE_DIRECTORY } from '../drizzle/constant/database-directory.constant';
import { DB_NAME } from '../drizzle/constant/db-name.constant';
import { REPLACED_DATABASE_PREFIX } from '../drizzle/constant/replaced-database-prefix.constant';
import { UNOPENABLE_DATABASE_PREFIX } from '../drizzle/constant/unopenable-database-prefix.constant';
import { DatabaseLifecycleOperationEnum } from '../drizzle/enum/database-lifecycle-operation.enum';
import { DatabaseLifecycleService } from '../drizzle/service/database-lifecycle.service';
import { reloadApp } from '../utils/reload-app.util';

export class AppResetService extends Context.Service<AppResetService>()('@budgie/app/AppResetService', {
    make: Effect.gen(function* () {
        const aiStorageReplacementService = yield* AiStorageReplacementService;
        const aiModelResidencyService = yield* AiModelResidencyService;
        const authService = yield* AuthService;
        const patternCacheService = yield* PatternCacheService;
        const databaseLifecycleService = yield* DatabaseLifecycleService;
        const siriCatalogService = yield* SiriCatalogService;
        const enableBankingSecureStore = yield* EnableBankingSecureStore;
        const cloudSyncStateStore = yield* CloudSyncStateStore;
        const databasePath = new File(DATABASE_DIRECTORY, DB_NAME).uri;

        const deleteFileIfExists = (file: File): void => {
            if (file.exists) {
                file.delete();
            }
        };

        const deleteDatabaseFiles = (path: string): void => {
            deleteFileIfExists(new File(path));
            deleteFileIfExists(new File(`${path}-wal`));
            deleteFileIfExists(new File(`${path}-shm`));
        };

        const runAllAndFailWithFirstError = Effect.fnUntraced(function* <E, R>(steps: Effect.Effect<void, E, R>[]) {
            const exits = yield* Effect.forEach(steps, step => Effect.exit(step));
            const failure = exits.find(Exit.isFailure);

            if (isDefined(failure)) {
                return yield* Effect.failCause(failure.cause);
            }
        });

        const runPrimaryResetSteps = Effect.fn('AppResetService.runPrimaryResetSteps')(function* () {
            yield* aiStorageReplacementService.pauseLongLivedRuntime();
            yield* aiModelResidencyService.suspend();
            yield* databaseLifecycleService.close();

            if (DATABASE_DIRECTORY.exists) {
                DATABASE_DIRECTORY.list()
                    .filter(entry =>
                        [REPLACED_DATABASE_PREFIX, UNOPENABLE_DATABASE_PREFIX, SWITCH_SAFETY_FILE].some(prefix =>
                            entry.name.startsWith(prefix)
                        )
                    )
                    .forEach(entry => {
                        entry.delete();
                    });
            }

            deleteDatabaseFiles(`${databasePath}.bak`);
            deleteDatabaseFiles(databasePath);
            yield* cloudSyncStateStore.clear;
        });

        const deleteCacheContents = Effect.fn('AppResetService.deleteCacheContents')(function* () {
            const cacheDirectory = new Directory(Paths.cache);

            if (cacheDirectory.exists) {
                yield* runAllAndFailWithFirstError(
                    cacheDirectory.list().map(item =>
                        Effect.sync(() => {
                            item.delete();
                        })
                    )
                );
            }
        });

        return {
            clearAllDataAndRestart: Effect.fn('AppResetService.clearAllDataAndRestart')(function* () {
                yield* databaseLifecycleService.run(
                    DatabaseLifecycleOperationEnum.RESET,
                    runAllAndFailWithFirstError([
                        runPrimaryResetSteps().pipe(Effect.andThen(authService.persistPin(null))),
                        deleteCacheContents(),
                        Effect.sync(() => {
                            patternCacheService.invalidate();
                        }),
                        siriCatalogService.clear(),
                        enableBankingSecureStore.forgetLastKey().pipe(Effect.orDie)
                    ])
                );
                yield* reloadApp;
            })
        };
    })
}) {
    static readonly layer = Layer.effect(AppResetService, AppResetService.make).pipe(
        Layer.provide([
            AiStorageReplacementService.layer,
            AiModelResidencyService.layer,
            AuthService.layer,
            PatternCacheService.layer,
            DatabaseLifecycleService.layer,
            SiriCatalogService.layer,
            EnableBankingSecureStore.layer,
            cloudSyncStateStoreLayer
        ])
    );
}
