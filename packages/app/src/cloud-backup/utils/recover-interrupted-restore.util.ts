import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import { File } from 'expo-file-system';

import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { DATABASE_DIRECTORY } from '../../@generic/drizzle/constant/database-directory.constant';
import { DB_NAME } from '../../@generic/drizzle/constant/db-name.constant';
import { DatabaseOpenError } from '../../@generic/drizzle/error/database-open.error';
import { deleteDatabaseFiles } from '../../@generic/drizzle/utils/delete-database-files.util';
import { deleteIfExists } from '../../@generic/utils/delete-if-exists.util';
import { RESTORE_SAFETY_COPY_LIFETIME_MILLISECONDS } from '../constant/restore-safety-copy-lifetime.constant';
import { RESTORE_SAFETY_FILES } from '../constant/restore-safety-files.constant';

import { discardRestoreSafetyCopy } from './discard-restore-safety-copy.util';

export const recoverInterruptedRestore = Effect.gen(function* () {
    if (!DATABASE_DIRECTORY.exists) {
        return;
    }

    const pendingFile = new File(DATABASE_DIRECTORY, RESTORE_SAFETY_FILES.pending);
    const safetyCopy = new File(DATABASE_DIRECTORY, RESTORE_SAFETY_FILES.copy);
    const hasPending = pendingFile.exists;
    const hasSafetyCopy = safetyCopy.exists;
    const cleanupFiles = [
        new File(DATABASE_DIRECTORY, RESTORE_SAFETY_FILES.source),
        new File(DATABASE_DIRECTORY, RESTORE_SAFETY_FILES.target),
        new File(DATABASE_DIRECTORY, RESTORE_SAFETY_FILES.partial)
    ].filter(file => file.exists);

    if (hasPending) {
        cleanupFiles.unshift(pendingFile);
    }

    if (!hasPending && !hasSafetyCopy && isEmptyArray(cleanupFiles)) {
        return;
    }

    yield* Effect.gen(function* () {
        const database = new File(DATABASE_DIRECTORY, DB_NAME);

        if (hasPending && !database.exists && hasSafetyCopy) {
            const recovering = new File(DATABASE_DIRECTORY, RESTORE_SAFETY_FILES.recovering);
            deleteIfExists(recovering);
            deleteDatabaseFiles(database.uri);
            yield* Effect.tryPromise({ try: () => safetyCopy.copy(recovering), catch: cause => DatabaseOpenError.make({ cause }) });
            yield* Effect.tryPromise({ try: () => recovering.move(database), catch: cause => DatabaseOpenError.make({ cause }) });
        }
    }).pipe(Effect.catchDefect(cause => Effect.fail(DatabaseOpenError.make({ cause }))));

    cleanupFiles.forEach(deleteIfExists);

    if (!hasSafetyCopy) {
        return;
    }

    const { lastModified } = safetyCopy;
    const now = yield* Clock.currentTimeMillis;

    if (isDefined(lastModified) && now - lastModified > RESTORE_SAFETY_COPY_LIFETIME_MILLISECONDS) {
        discardRestoreSafetyCopy();
    }
});
