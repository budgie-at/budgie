import * as Effect from 'effect/Effect';
import { File } from 'expo-file-system';

import { isDefined } from '@rnw-community/shared';

import { DATABASE_DIRECTORY } from '../constant/database-directory.constant';
import { DB_NAME } from '../constant/db-name.constant';
import { DatabaseIntegrityError } from '../error/database-integrity.error';

import { deleteDatabaseFiles } from './delete-database-files.util';

const sidecars = ['-wal', '-shm', '-journal'];

const moveDatabaseFiles = (sourcePath: string, destinationPath: string, suffixes: readonly string[]) =>
    Effect.forEach(
        suffixes,
        suffix => {
            const sourceFile = new File(`${sourcePath}${suffix}`);

            return sourceFile.exists ? Effect.promise(() => sourceFile.move(new File(`${destinationPath}${suffix}`))) : Effect.void;
        },
        { discard: true }
    );

export const replaceDatabaseFiles = Effect.fnUntraced(function* (
    stagedPath: string,
    backupPath: string,
    swap?: Readonly<Record<'begin' | 'commit' | 'rollback' | 'cleanup' | 'end', Effect.Effect<void>>>
) {
    const livePath = new File(DATABASE_DIRECTORY, DB_NAME).uri;
    const suffixes = ['', ...sidecars];

    if (!new File(stagedPath).exists || suffixes.some(suffix => new File(`${backupPath}${suffix}`).exists)) {
        return yield* DatabaseIntegrityError.make();
    }

    const removePromoted = Effect.sync(() => {
        deleteDatabaseFiles(livePath);
    });
    const restore = moveDatabaseFiles(backupPath, livePath, [...sidecars, '']).pipe(Effect.andThen(swap?.end ?? Effect.void));

    if (isDefined(swap)) {
        yield* swap.begin.pipe(Effect.onError(() => swap.end));
    }

    yield* moveDatabaseFiles(livePath, backupPath, suffixes).pipe(
        Effect.andThen(Effect.promise(() => new File(stagedPath).move(new File(livePath))).pipe(Effect.onError(() => removePromoted))),
        Effect.onError(() => restore)
    );

    if (isDefined(swap)) {
        yield* swap.commit.pipe(Effect.onError(() => swap.rollback.pipe(Effect.andThen(removePromoted), Effect.andThen(restore))));
        yield* swap.cleanup;
    }
});
