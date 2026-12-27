import { formatToMillis } from 'drizzle-orm/migrator.utils';
import * as Effect from 'effect/Effect';

import latestMigration from '../../../../drizzle/latest-migration.json';
import { UnsupportedBackupError } from '../error/unsupported-backup.error';

import { isSupportedMigrationCreatedAt } from './is-supported-migration-created-at.util';
import { readLastMigrationCreatedAt } from './read-last-migration-created-at.util';

import type * as SqlClient from 'effect/sql/SqlClient';

export const verifyBackupMigration = Effect.fn('verifyBackupMigration')(function* (client: SqlClient.SqlClient) {
    const lastCreatedAt = yield* readLastMigrationCreatedAt(client);

    if (!isSupportedMigrationCreatedAt(lastCreatedAt)) {
        return yield* UnsupportedBackupError.make({ isFromNewerVersion: false });
    }

    const bundledCreatedAts = latestMigration.names.map(name => formatToMillis(name.slice(0, 14)));
    const baselineCreatedAt = Math.min(...bundledCreatedAts);
    const appliedMigrations = yield* client<{ readonly createdAt: number }>`SELECT created_at AS createdAt FROM __drizzle_migrations`;

    if (appliedMigrations.some(({ createdAt }) => createdAt >= baselineCreatedAt && !bundledCreatedAts.includes(createdAt))) {
        return yield* UnsupportedBackupError.make({ isFromNewerVersion: true });
    }
});
