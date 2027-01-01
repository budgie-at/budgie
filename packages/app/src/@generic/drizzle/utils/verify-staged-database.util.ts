import * as SqliteClient from '@effect/sql-sqlite-react-native/SqliteClient';
import * as Effect from 'effect/Effect';
import { File } from 'expo-file-system';

import { isDefined } from '@rnw-community/shared';

import { DATABASE_DIRECTORY } from '../constant/database-directory.constant';
import { DatabaseLifecycleOperationEnum } from '../enum/database-lifecycle-operation.enum';
import { DatabaseIntegrityError } from '../error/database-integrity.error';

import { openSqliteClient } from './open-sqlite-client.util';
import { readLastMigrationCreatedAt } from './read-last-migration-created-at.util';
import { verifyBackupVersion } from './verify-backup-version.util';

export const verifyStagedDatabase = Effect.fn('verifyStagedDatabase')(function* (
    databaseName: string,
    key: string | null,
    operation = DatabaseLifecycleOperationEnum.IMPORT
) {
    yield* Effect.gen(function* () {
        const client = yield* openSqliteClient(databaseName, key);

        yield* client`PRAGMA journal_mode = DELETE`.raw;

        const lastCreatedAt = yield* readLastMigrationCreatedAt(client);
        if (operation !== DatabaseLifecycleOperationEnum.REKEY) {
            yield* verifyBackupVersion(lastCreatedAt);
        } else if (!isDefined(lastCreatedAt)) {
            return yield* DatabaseIntegrityError.make();
        }

        const rows = yield* client<{ readonly quick_check: string }>`PRAGMA quick_check(1)`;

        if (rows.length !== 1 || rows.at(0)?.quick_check !== 'ok') {
            return yield* DatabaseIntegrityError.make();
        }
    }).pipe(SqliteClient.withAsyncQuery, Effect.scoped, Effect.catchTags({ SqlError: () => Effect.fail(DatabaseIntegrityError.make()) }));

    if (new File(DATABASE_DIRECTORY, `${databaseName}-wal`).exists) {
        return yield* DatabaseIntegrityError.make();
    }
});
