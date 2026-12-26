import { SyncRecordRepository } from '@budgie/contracts';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { CloudSyncDeviceRecordSchema } from '../constant/cloud-sync-device-record-schema.constant';
import { CLOUD_SYNC_RECORDS } from '../constant/cloud-sync-records.constant';
import { SYNC_DEVICE_VERSION } from '../constant/sync-device-version.constant';
import { CloudSyncInstallId } from '../port/cloud-sync-install-id.port';

export class SyncDeviceService extends Context.Service<SyncDeviceService>()('@budgie/cloud-sync/SyncDeviceService', {
    make: Effect.gen(function* () {
        const getInstallId = yield* CloudSyncInstallId;
        const syncRecordRepository = yield* SyncRecordRepository;
        const activeWithinMilliseconds = 7 * 24 * 60 * 60 * 1000;

        return {
            hasOutdatedDevice: Effect.fn('SyncDeviceService.hasOutdatedDevice')(function* () {
                const installId = yield* getInstallId;
                const activeSince = (yield* Clock.currentTimeMillis) - activeWithinMilliseconds;
                const records = yield* syncRecordRepository.findByRecordType(CLOUD_SYNC_RECORDS.deviceRecordType);

                return records.some(
                    ({ payload, schemaVersion, syncId }) =>
                        syncId !== installId &&
                        schemaVersion < SYNC_DEVICE_VERSION &&
                        Option.exists(
                            Schema.decodeUnknownOption(CloudSyncDeviceRecordSchema)(payload),
                            ({ encryptedFields }) => encryptedFields.lastSyncedAt >= activeSince
                        )
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncDeviceService, SyncDeviceService.make).pipe(Layer.provide(SyncRecordRepository.layer));
}
