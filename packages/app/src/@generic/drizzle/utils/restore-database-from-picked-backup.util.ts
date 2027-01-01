import { CloudSyncStateStore } from '@budgie/cloud-sync';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';

import { isNotEmptyString } from '@rnw-community/shared';

import { IMPORTED_CLOUD_SYNC_STATE } from '../../../cloud-sync/constant/imported-cloud-sync-state.constant';
import { reloadApp } from '../../utils/reload-app.util';
import { DATABASE_DIRECTORY } from '../constant/database-directory.constant';
import { UNOPENABLE_DATABASE_PREFIX } from '../constant/unopenable-database-prefix.constant';

import { readDatabaseKey } from './read-database-key.util';
import { replaceDatabaseFiles } from './replace-database-files.util';
import { stageBackupFile } from './stage-backup-file.util';
import { verifyStagedDatabase } from './verify-staged-database.util';

const probeDatabaseName = 'restore-probe.db';

const replaceDatabaseFromUri = Effect.fn('restoreDatabaseFromPickedBackup.replaceDatabaseFromUri')(function* (sourceUri: string) {
    yield* stageBackupFile(sourceUri, probeDatabaseName);
    const databaseKey = yield* readDatabaseKey;
    yield* verifyStagedDatabase(probeDatabaseName, databaseKey);

    const cloudSyncStateStore = yield* CloudSyncStateStore;
    const previousState = yield* cloudSyncStateStore.read;
    const probePath = new File(DATABASE_DIRECTORY, probeDatabaseName).uri;
    const unopenablePath = new File(DATABASE_DIRECTORY, `${UNOPENABLE_DATABASE_PREFIX}${yield* Clock.currentTimeMillis}`).uri;

    yield* cloudSyncStateStore.update(IMPORTED_CLOUD_SYNC_STATE).pipe(
        Effect.andThen(replaceDatabaseFiles(probePath, unopenablePath)),
        Effect.onError(() => cloudSyncStateStore.update(previousState)),
        Effect.uninterruptible
    );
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
