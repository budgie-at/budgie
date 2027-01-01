import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { listContents, unzip } from 'react-native-zip-archive';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { toNativePath } from '../../utils/to-native-path.util';
import { BackupArchiveMissingDatabaseError } from '../error/backup-archive-missing-database.error';
import { DatabaseIntegrityError } from '../error/database-integrity.error';
import { InsufficientStorageError } from '../error/insufficient-storage.error';
import { UnsupportedBackupError } from '../error/unsupported-backup.error';

const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04];
const DATABASE_EXTENSION = '.db';

const isZipFile = Effect.fn('resolveBackupFile.isZipFile')(function* (sourceUri: string) {
    const signature = yield* Effect.acquireUseRelease(
        Effect.sync(() => new File(sourceUri).open(FileMode.ReadOnly)),
        handle => Effect.promise(() => handle.readBytes(ZIP_SIGNATURE.length)),
        handle =>
            Effect.sync(() => {
                handle.close();
            })
    );

    return ZIP_SIGNATURE.every((byte, index) => signature[index] === byte);
});

export const resolveBackupFile = Effect.fn('resolveBackupFile')(function* (sourceUri: string) {
    if (!(yield* isZipFile(sourceUri))) {
        const journal = new File(`${sourceUri}-journal`);

        if (journal.exists && isPositiveNumber(journal.size)) {
            return yield* DatabaseIntegrityError.make();
        }

        return sourceUri;
    }

    const extractedAt = yield* Clock.currentTimeMillis;
    const extractDirectory = yield* Effect.acquireRelease(
        Effect.sync(() => {
            const directory = new Directory(Paths.cache, `backup-extract-${extractedAt}`);

            directory.create({ idempotent: true, intermediates: true });

            return directory;
        }),
        directory =>
            Effect.sync(() => {
                if (directory.exists) {
                    directory.delete();
                }
            })
    );

    const entries = yield* Effect.promise(() => listContents(toNativePath(sourceUri)));
    const databaseEntry = entries.find(entry => {
        const segments = entry.path.split('/');

        return (
            !entry.isDirectory &&
            entry.path.endsWith(DATABASE_EXTENSION) &&
            !segments.some(segment => segment === '..' || segment === '__MACOSX' || segment.startsWith('._'))
        );
    });
    const { availableDiskSpace } = Paths;

    if (!isDefined(databaseEntry)) {
        return yield* BackupArchiveMissingDatabaseError.make();
    }

    const hasRequiredSidecar = entries.some(
        ({ size, path }) => size !== 0 && (path === `${databaseEntry.path}-wal` || path === `${databaseEntry.path}-journal`)
    );

    if (hasRequiredSidecar) {
        return yield* DatabaseIntegrityError.make();
    }

    const hasAmbiguousEntries =
        entries.filter(entry => entry.path === databaseEntry.path || entry.path.startsWith(`${databaseEntry.path}/`)).length > 1;

    if (hasAmbiguousEntries) {
        return yield* UnsupportedBackupError.make({ isFromNewerVersion: false });
    }

    if (isPositiveNumber(availableDiskSpace) && databaseEntry.size > availableDiskSpace) {
        return yield* InsufficientStorageError.make();
    }

    yield* Effect.promise(() => unzip(toNativePath(sourceUri), toNativePath(extractDirectory.uri), [databaseEntry.path]));

    return new File(extractDirectory, ...databaseEntry.path.split('/')).uri;
});
