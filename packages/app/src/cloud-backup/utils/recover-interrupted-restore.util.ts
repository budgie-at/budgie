import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import { File } from 'expo-file-system';

import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { DATABASE_DIRECTORY } from '../../@generic/drizzle/constant/database-directory.constant';
import { DB_NAME } from '../../@generic/drizzle/constant/db-name.constant';
import { DatabaseOpenError } from '../../@generic/drizzle/error/database-open.error';
import { deleteIfExists } from '../../@generic/utils/delete-if-exists.util';
import { RESTORE_SAFETY_COPY_LIFETIME_MILLISECONDS } from '../constant/restore-safety-copy-lifetime.constant';
import { RESTORE_SAFETY_FILES } from '../constant/restore-safety-files.constant';

import { discardRestoreSafetyCopy } from './discard-restore-safety-copy.util';

export const recoverInterruptedRestore = Effect.gen(function* () {
    if (!DATABASE_DIRECTORY.exists) {
        return;
    }

    const existingNames = new Set(DATABASE_DIRECTORY.list().map(entry => entry.name));
    const hasPending = existingNames.has(RESTORE_SAFETY_FILES.pending);
    const hasSafetyCopy = existingNames.has(RESTORE_SAFETY_FILES.copy);
    const cleanupNames = [
        RESTORE_SAFETY_FILES.pending,
        RESTORE_SAFETY_FILES.source,
        RESTORE_SAFETY_FILES.target,
        RESTORE_SAFETY_FILES.partial
    ].filter(name => existingNames.has(name));

    if (!hasPending && !hasSafetyCopy && isEmptyArray(cleanupNames)) {
        return;
    }

    const safetyCopy = yield* Effect.gen(function* () {
        const database = new File(DATABASE_DIRECTORY, DB_NAME);
        const recoverySafetyCopy = new File(DATABASE_DIRECTORY, RESTORE_SAFETY_FILES.copy);

        if (hasPending && !database.exists && hasSafetyCopy) {
            const recovering = new File(DATABASE_DIRECTORY, RESTORE_SAFETY_FILES.recovering);
            [recovering, new File(DATABASE_DIRECTORY, `${DB_NAME}-wal`), new File(DATABASE_DIRECTORY, `${DB_NAME}-shm`)].forEach(
                deleteIfExists
            );
            yield* Effect.tryPromise({ try: () => recoverySafetyCopy.copy(recovering), catch: cause => DatabaseOpenError.make({ cause }) });
            yield* Effect.tryPromise({ try: () => recovering.move(database), catch: cause => DatabaseOpenError.make({ cause }) });
        }

        return recoverySafetyCopy;
    }).pipe(Effect.catchDefect(cause => Effect.fail(DatabaseOpenError.make({ cause }))));

    cleanupNames.forEach(name => {
        deleteIfExists(new File(DATABASE_DIRECTORY, name));
    });

    if (!hasSafetyCopy) {
        return;
    }

    const { lastModified } = safetyCopy;
    const now = yield* Clock.currentTimeMillis;

    if (isDefined(lastModified) && now - lastModified > RESTORE_SAFETY_COPY_LIFETIME_MILLISECONDS) {
        discardRestoreSafetyCopy();
    }
});
