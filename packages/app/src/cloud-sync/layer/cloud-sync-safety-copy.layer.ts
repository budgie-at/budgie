import { CloudSyncSafetyCopy } from '@budgie/cloud-sync';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import { File } from 'expo-file-system';

import { isNotEmptyString } from '@rnw-community/shared';

import { DATABASE_DIRECTORY } from '../../@generic/drizzle/constant/database-directory.constant';
import { DatabaseRekeyService } from '../../@generic/drizzle/service/database-rekey.service';
import { readDatabaseKey } from '../../@generic/drizzle/utils/read-database-key.util';
import { RESTORE_SAFETY_FILES, SWITCH_SAFETY_FILE } from '../../cloud-backup/constant/restore-safety-files.constant';
import { writeRestoreSafetyCopy } from '../../cloud-backup/utils/write-restore-safety-copy.util';

export const cloudSyncSafetyCopyLayer = Layer.effect(
    CloudSyncSafetyCopy,
    Effect.gen(function* () {
        const rekey = yield* DatabaseRekeyService;

        const create = Effect.fnUntraced(function* (fileName: string) {
            const key = yield* readDatabaseKey;
            yield* writeRestoreSafetyCopy(isNotEmptyString(key) ? key : null, fileName).pipe(
                Effect.provideService(DatabaseRekeyService, rekey)
            );
        });

        return {
            create: create(RESTORE_SAFETY_FILES.copy),
            createForSwitch: Effect.suspend(() =>
                new File(DATABASE_DIRECTORY, SWITCH_SAFETY_FILE).exists ? Effect.void : create(SWITCH_SAFETY_FILE)
            )
        };
    })
).pipe(Layer.provide(DatabaseRekeyService.layer));
