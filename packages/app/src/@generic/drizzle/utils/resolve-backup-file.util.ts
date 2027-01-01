import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { listContents, unzip } from 'react-native-zip-archive';

import { isDefined, isNotEmptyString, isPositiveNumber } from '@rnw-community/shared';

import { toNativePath } from '../../utils/to-native-path.util';
import { BackupArchiveMissingDatabaseError } from '../error/backup-archive-missing-database.error';
import { DatabaseIntegrityError } from '../error/database-integrity.error';
import { InsufficientStorageError } from '../error/insufficient-storage.error';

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

    const entries = (yield* Effect.promise(() => listContents(toNativePath(sourceUri)))).map(entry => {
        const path = entry.path.replaceAll('\\', '/');
        const segments = path.split('/').filter(segment => isNotEmptyString(segment) && segment !== '.');
        const normalizedPath = segments.join('/');
        const isUnsafe = path.startsWith('/') || path.includes('\0') || segments.includes('..') || /^[a-z]:/iu.test(normalizedPath);
        const isDatabase =
            !entry.isDirectory &&
            entry.path.endsWith(DATABASE_EXTENSION) &&
            !segments.some(segment => segment === '__MACOSX' || segment.startsWith('._'));

        return { ...entry, normalizedPath, isUnsafe, isDatabase, isEmpty: entry.size === 0 };
    });
    const databaseEntry = entries.find(entry => entry.isDatabase);
    const { availableDiskSpace } = Paths;

    if (entries.some(entry => entry.isUnsafe)) {
        return yield* DatabaseIntegrityError.make();
    }

    if (!isDefined(databaseEntry)) {
        return yield* BackupArchiveMissingDatabaseError.make();
    }

    const databasePath = databaseEntry.normalizedPath;
    const walPath = `${databasePath}-wal`;
    const journalPath = `${databasePath}-journal`;
    const nestedPathPrefix = `${databasePath}/`;
    const hasConflictingEntry = entries.some(
        entry =>
            entry !== databaseEntry &&
            (entry.isDatabase ||
                entry.normalizedPath === databasePath ||
                entry.normalizedPath.startsWith(nestedPathPrefix) ||
                ((entry.normalizedPath === walPath || entry.normalizedPath === journalPath) && !entry.isEmpty))
    );

    if (hasConflictingEntry) {
        return yield* DatabaseIntegrityError.make();
    }

    if (isPositiveNumber(availableDiskSpace) && databaseEntry.size > availableDiskSpace) {
        return yield* InsufficientStorageError.make();
    }

    yield* Effect.promise(() => unzip(toNativePath(sourceUri), toNativePath(extractDirectory.uri), [databaseEntry.path]));

    const extractedFile = new File(extractDirectory, databaseEntry.path);

    return extractedFile.exists ? extractedFile.uri : new File(extractDirectory, databasePath).uri;
});
