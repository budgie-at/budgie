import { SYNC_RECORD_SCHEMA_VERSION, SyncApplyService, SyncDeviceService } from '@budgie/cloud-sync';
import { PERSONAL_SYNC_ZONE, SyncRecordRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import {
    fetchedEvent,
    flattenBatches,
    INSTALL_ID,
    makeSyncServiceContext,
    reconfigureAndAcknowledgeMeta,
    runSyncService,
    savedFrom,
    sentEvent
} from '../../harness';

const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;
const NEW_VERSION = SYNC_RECORD_SCHEMA_VERSION + 1;

const DEVICES = [
    { device: 'an old device that synced today', installId: 'install-b', version: SYNC_RECORD_SCHEMA_VERSION, daysAgo: 0, expected: true },
    { device: 'an updated device', installId: 'install-b', version: NEW_VERSION, daysAgo: 0, expected: false },
    { device: 'an old device unused for 8 days', installId: 'install-b', version: SYNC_RECORD_SCHEMA_VERSION, daysAgo: 8, expected: false },
    {
        device: 'this device before its new record is sent',
        installId: INSTALL_ID,
        version: SYNC_RECORD_SCHEMA_VERSION,
        daysAgo: 0,
        expected: false
    }
];

const storeDevice = (installId: string, schemaVersion: number, lastSyncedAt: number) =>
    Effect.flatMap(SyncRecordRepository, records =>
        records.upsert({
            syncZone: PERSONAL_SYNC_ZONE,
            syncId: installId,
            recordType: 'SyncDevice',
            systemFields: null,
            payload: JSON.stringify({ encryptedFields: { installId, lastSyncedAt } }),
            schemaVersion
        })
    );

describe('cloud-sync/device version', () => {
    it.effect.each(DEVICES)('warns about $device: $expected', ({ installId, version, daysAgo, expected }) =>
        makeSyncServiceContext().run(
            Effect.gen(function* () {
                yield* TestClock.setTime(Date.now());
                yield* storeDevice(installId, version, Date.now() - daysAgo * DAY_MILLISECONDS);

                expect(yield* (yield* SyncDeviceService).hasOutdatedDevice()).toBe(expected);
            })
        )
    );

    it.effect('publishes the new version once right after an update', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                const now = Date.now();
                const readHeartbeats = () =>
                    flattenBatches(context.transport.calls.savedBatches).filter(({ recordType }) => recordType === 'SyncDevice');

                yield* TestClock.setTime(now);
                yield* storeDevice(INSTALL_ID, SYNC_RECORD_SCHEMA_VERSION, now);
                yield* reconfigureAndAcknowledgeMeta(context, service);

                expect(readHeartbeats().map(({ schemaVersion }) => schemaVersion)).toEqual([NEW_VERSION]);

                yield* service.handleSentChanges(sentEvent({ savedRecords: savedFrom(readHeartbeats(), 'system-device') }));
                yield* service.drain;

                expect(readHeartbeats()).toHaveLength(1);
            })
        )
    );

    it.effect('keeps syncing when another device publishes a newer version', () =>
        runSyncService((context, service) =>
            Effect.gen(function* () {
                yield* reconfigureAndAcknowledgeMeta(context, service);
                yield* service.handleFetchedChanges(
                    fetchedEvent([
                        {
                            zoneName: 'Personal',
                            ownerName: '__defaultOwner__',
                            recordName: 'install-b',
                            recordType: 'SyncDevice',
                            systemFields: 'system-device',
                            schemaVersion: NEW_VERSION + 1,
                            encryptedFields: { installId: 'install-b', lastSyncedAt: 0 }
                        }
                    ])
                );

                expect(yield* (yield* SyncApplyService).findPausedZones).toEqual([]);
                expect((yield* (yield* SyncRecordRepository).find(PERSONAL_SYNC_ZONE, 'install-b'))?.schemaVersion).toBe(NEW_VERSION + 1);
            })
        )
    );
});
