import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import latestMigration from '../../../../drizzle/latest-migration.json';
import { UnsupportedBackupError } from '../error/unsupported-backup.error';

import { isSupportedMigrationCreatedAt } from './is-supported-migration-created-at.util';
import { readLastMigrationCreatedAt } from './read-last-migration-created-at.util';

import type * as SqlClient from 'effect/sql/SqlClient';

export const verifyBackupMigration = Effect.fn('verifyBackupMigration')(function* (client: SqlClient.SqlClient) {
    const lastCreatedAt = yield* readLastMigrationCreatedAt(client);
    const isFromNewerVersion = isDefined(lastCreatedAt) && lastCreatedAt > latestMigration.createdAt;

    if (isFromNewerVersion || !isSupportedMigrationCreatedAt(lastCreatedAt)) {
        return yield* UnsupportedBackupError.make({ isFromNewerVersion });
    }
});
