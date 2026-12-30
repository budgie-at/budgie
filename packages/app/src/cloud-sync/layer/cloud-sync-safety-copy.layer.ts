import { CloudSyncSafetyCopy } from '@budgie/cloud-sync';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isNotEmptyString } from '@rnw-community/shared';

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
            createForSwitch: create(SWITCH_SAFETY_FILE)
        };
    })
).pipe(Layer.provide(DatabaseRekeyService.layer));
