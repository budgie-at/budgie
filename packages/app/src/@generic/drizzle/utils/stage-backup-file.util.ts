import * as Effect from 'effect/Effect';
import { File } from 'expo-file-system';

import { DATABASE_DIRECTORY } from '../constant/database-directory.constant';

import { deleteDatabaseFiles } from './delete-database-files.util';
import { resolveBackupFile } from './resolve-backup-file.util';

export const stageBackupFile = Effect.fnUntraced(function* (sourceUri: string, databaseName: string) {
    const backupUri = yield* resolveBackupFile(sourceUri);
    const targetUri = new File(DATABASE_DIRECTORY, databaseName).uri;
    const wal = new File(`${backupUri}-wal`);

    deleteDatabaseFiles(targetUri);
    yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
            deleteDatabaseFiles(targetUri);
        })
    );
    yield* Effect.promise(() => new File(backupUri).copy(new File(targetUri)));

    if (wal.exists) {
        yield* Effect.promise(() => wal.copy(new File(`${targetUri}-wal`)));
    }
});
