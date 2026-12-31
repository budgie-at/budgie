import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import latestMigration from '../../../../drizzle/latest-migration.json';
import { UnsupportedBackupError } from '../error/unsupported-backup.error';

import { isSupportedMigrationCreatedAt } from './is-supported-migration-created-at.util';

export const verifyBackupVersion = Effect.fnUntraced(function* (lastCreatedAt: number | null) {
    const isFromNewerVersion = isDefined(lastCreatedAt) && lastCreatedAt > latestMigration.createdAt;

    if (isFromNewerVersion || !isSupportedMigrationCreatedAt(lastCreatedAt)) {
        return yield* UnsupportedBackupError.make({ isFromNewerVersion });
    }
});
