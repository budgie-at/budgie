import { CloudSyncStateStore } from '@budgie/cloud-sync';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';

import { isNotEmptyString } from '@rnw-community/shared';

import { IMPORTED_CLOUD_SYNC_STATE } from '../../../cloud-sync/constant/imported-cloud-sync-state.constant';
import { reloadApp } from '../../utils/reload-app.util';
import { DATABASE_DIRECTORY } from '../constant/database-directory.constant';
import { DB_NAME } from '../constant/db-name.constant';
import { UnsupportedBackupError } from '../error/unsupported-backup.error';

import { isSupportedMigrationCreatedAt } from './is-supported-migration-created-at.util';
import { openSqliteClient } from './open-sqlite-client.util';
import { readDatabaseKey } from './read-database-key.util';
import { readLastMigrationCreatedAt } from './read-last-migration-created-at.util';
import { resolveBackupFile } from './resolve-backup-file.util';

const probeDatabaseName = 'restore-probe.db';

const moveIfExists = Effect.fnUntraced(function* (sourceName: string, destinationName: string) {
    const sourceFile = new File(DATABASE_DIRECTORY, sourceName);

    if (sourceFile.exists) {
        yield* Effect.promise(() => sourceFile.move(new File(DATABASE_DIRECTORY, destinationName)));
    }
});

const verifyProbe = Effect.fn('restoreDatabaseFromPickedBackup.verifyProbe')(function* () {
    const databaseKey = yield* readDatabaseKey;
    const probeClient = yield* openSqliteClient(probeDatabaseName, databaseKey);
    const lastCreatedAt = yield* readLastMigrationCreatedAt(probeClient);

    if (!isSupportedMigrationCreatedAt(lastCreatedAt)) {
        return yield* UnsupportedBackupError.make();
    }
}, Effect.scoped);

const replaceDatabaseFromUri = Effect.fn('restoreDatabaseFromPickedBackup.replaceDatabaseFromUri')(function* (sourceUri: string) {
    const probeFile = new File(DATABASE_DIRECTORY, probeDatabaseName);

    if (probeFile.exists) {
        probeFile.delete();
    }

    const backupUri = yield* resolveBackupFile(sourceUri);

    yield* Effect.promise(() => new File(backupUri).copy(probeFile));
    yield* verifyProbe().pipe(
        Effect.onError(() =>
            Effect.sync(() => {
                probeFile.delete();
            })
        )
    );

    yield* (yield* CloudSyncStateStore).update(IMPORTED_CLOUD_SYNC_STATE);

    const unopenableName = `${DB_NAME}.unopenable-${yield* Clock.currentTimeMillis}`;

    yield* Effect.forEach(['', '-wal', '-shm'], suffix => moveIfExists(`${DB_NAME}${suffix}`, `${unopenableName}${suffix}`), {
        discard: true
    });
    yield* moveIfExists(probeDatabaseName, DB_NAME);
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
