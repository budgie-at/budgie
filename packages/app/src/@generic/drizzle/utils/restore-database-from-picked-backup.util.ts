import { CloudSyncStateStore } from '@budgie/cloud-sync';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';

import { isNotEmptyString } from '@rnw-community/shared';

import { reloadApp } from '../../utils/reload-app.util';
import { DATABASE_DIRECTORY } from '../constant/database-directory.constant';
import { DB_NAME } from '../constant/db-name.constant';
import { UNOPENABLE_DATABASE_PREFIX } from '../constant/unopenable-database-prefix.constant';
import { DatabaseSwapService } from '../service/database-swap.service';

import { readDatabaseKey } from './read-database-key.util';
import { replaceDatabaseFiles } from './replace-database-files.util';
import { stageBackupFile } from './stage-backup-file.util';
import { verifyStagedDatabase } from './verify-staged-database.util';

const probeDatabaseName = 'restore-probe.db';

const replaceDatabaseFromUri = Effect.fn('restoreDatabaseFromPickedBackup.replaceDatabaseFromUri')(function* (sourceUri: string) {
    const databaseSwapService = yield* DatabaseSwapService;
    yield* databaseSwapService.ensureIdle;
    yield* stageBackupFile(sourceUri, probeDatabaseName);
    const databaseKey = yield* readDatabaseKey;
    yield* verifyStagedDatabase(probeDatabaseName, databaseKey);

    const cloudSyncStateStore = yield* CloudSyncStateStore;
    const previousState = yield* cloudSyncStateStore.read;
    const probePath = new File(DATABASE_DIRECTORY, probeDatabaseName).uri;
    const backupName = `${UNOPENABLE_DATABASE_PREFIX}${yield* Clock.currentTimeMillis}`;
    const swap = {
        key: databaseKey,
        backupName,
        isImport: true,
        ...(!new File(DATABASE_DIRECTORY, DB_NAME).exists && { wasOriginalMissing: true })
    };

    yield* replaceDatabaseFiles(probePath, new File(DATABASE_DIRECTORY, backupName).uri, {
        begin: databaseSwapService.begin(swap),
        commit: databaseSwapService.commit(swap),
        rollback: cloudSyncStateStore.update(previousState),
        cleanup: databaseSwapService.cleanup(swap),
        end: databaseSwapService.end
    }).pipe(Effect.uninterruptible);
}, Effect.scoped);

export const restoreDatabaseFromPickedBackup = Effect.fn('restoreDatabaseFromPickedBackup')(function* () {
    const result = yield* Effect.promise(() =>
        DocumentPicker.getDocumentAsync({
            type: ['application/x-sqlite3', 'application/zip', 'application/octet-stream', '*/*'],
            copyToCacheDirectory: true
        })
    );
    const uri = result.assets?.at(0)?.uri;

    if (result.canceled || !isNotEmptyString(uri)) {
        return;
    }

    yield* replaceDatabaseFromUri(uri);
    yield* reloadApp;
});
