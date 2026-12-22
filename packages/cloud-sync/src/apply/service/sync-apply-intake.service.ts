import { SyncRecordRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Predicate from 'effect/Predicate';
import * as Result from 'effect/Result';

import { isDefined, isEmptyArray, isNotEmptyArray, isNotEmptyString, isRecord, isString } from '@rnw-community/shared';

import { SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE } from '../constant/sync-schema-paused.constant';
import { SyncPendingRepository } from '../repository/sync-pending.repository';
import { getSyncItemKey } from '../utils/get-sync-item-key.util';
import { readStoredMovedTo } from '../utils/read-stored-moved-to.util';
import { stringifySyncJson } from '../utils/stringify-sync-json.util';
import { toSyncApplyItem } from '../utils/to-sync-apply-item.util';

import { SyncApplyReplayService } from './sync-apply-replay.service';

import type { SyncApplyItemInterface } from '../interface/sync-apply-item.interface';
import type { SyncIncomingDeletionInterface } from '../interface/sync-incoming-deletion.interface';
import type { SyncIncomingRecordInterface } from '../interface/sync-incoming-record.interface';
import type { SyncApplyTracker } from '../utils/sync-apply-tracker.util';
import type { SyncRecordCreateEntityInterface } from '@budgie/contracts';

export class SyncApplyIntakeService extends Context.Service<SyncApplyIntakeService>()('@budgie/cloud-sync/SyncApplyIntakeService', {
    make: Effect.gen(function* () {
        const pendingRepository = yield* SyncPendingRepository;
        const recordRepository = yield* SyncRecordRepository;
        const replayService = yield* SyncApplyReplayService;

        const readZone = (raw: unknown): string => (isRecord(raw) && isString(raw['zone']) ? raw['zone'] : '');

        const holdPaused = (
            payload: string,
            systemFields: string | null,
            record: Pick<SyncIncomingDeletionInterface, 'recordName' | 'recordType' | 'zone'>
        ) =>
            pendingRepository.addPending({
                syncZone: record.zone,
                syncId: record.recordName,
                recordType: record.recordType,
                missingRecordType: SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE,
                missingSyncId: record.zone,
                systemFields,
                payload
            });

        const holdPausedDeletion = Effect.fnUntraced(function* (deletion: SyncIncomingDeletionInterface) {
            const { zone, recordName, recordType } = deletion;
            const payload = yield* stringifySyncJson({ deletion: true, recordType, recordName, zone });

            yield* holdPaused(payload, null, deletion);
        });

        return {
            holdPausedDeletion,
            intake: Effect.fn('SyncApplyIntakeService.intake')(function* (
                records: readonly SyncIncomingRecordInterface[],
                pausedZones: Set<string>,
                tracker: SyncApplyTracker
            ) {
                const decodedItems: SyncApplyItemInterface[] = [];

                for (const incoming of records) {
                    const decodedResult = yield* Effect.result(toSyncApplyItem(incoming.record, incoming.systemFields));

                    if (Result.isFailure(decodedResult)) {
                        const error = decodedResult.failure;

                        if (Predicate.isTagged(error, 'SyncSchemaVersionUnsupportedError')) {
                            const zone = readZone(incoming.record);

                            pausedZones.add(zone);
                            const payload = yield* stringifySyncJson(incoming.record);

                            yield* holdPaused(payload, incoming.systemFields, {
                                recordType: error.recordType,
                                recordName: error.recordName,
                                zone
                            });
                        } else {
                            tracker.reject({ recordType: error.recordType, recordName: error.recordName, reason: error.message });
                        }
                    } else {
                        const item = decodedResult.success;

                        if (pausedZones.has(item.decoded.zone)) {
                            yield* holdPaused(item.envelopeJson, item.systemFields, item.decoded);
                        } else {
                            decodedItems.push(item);
                        }
                    }
                }

                if (isEmptyArray(decodedItems)) {
                    return [];
                }

                const uniqueKeys = [
                    ...new Map(
                        decodedItems.map(item => [getSyncItemKey(item), { syncZone: item.decoded.zone, syncId: item.decoded.recordName }])
                    ).values()
                ];
                const pendingRows = yield* pendingRepository.findPendingByKeys(uniqueKeys);
                const storedRows = yield* recordRepository.findByKeys(uniqueKeys);
                const pendingByKey = new Map<string, (typeof pendingRows)[number]>(
                    pendingRows.map(row => [`${row.syncZone}|${row.syncId}`, row])
                );
                const storedByKey = new Map<string, (typeof storedRows)[number]>(
                    storedRows.map(row => [`${row.syncZone}|${row.syncId}`, row])
                );
                const systemFieldRefreshes = new Map<string, SyncRecordCreateEntityInterface>();
                const fresh: SyncApplyItemInterface[] = [];
                const replayed: SyncApplyItemInterface[] = [];

                for (const item of decodedItems) {
                    const key = getSyncItemKey(item);
                    const pending = pendingByKey.get(key);
                    const stored = storedByKey.get(key);
                    const isStoredTombstone = isDefined(stored) && isNotEmptyString(readStoredMovedTo(stored.payload));
                    const latest = pending ?? (isStoredTombstone ? null : stored);

                    if (isDefined(latest) && latest.payload === item.envelopeJson) {
                        const isSystemFieldsRefresh = isDefined(stored) && !isDefined(pending) && stored.systemFields !== item.systemFields;

                        if (isSystemFieldsRefresh) {
                            systemFieldRefreshes.set(key, {
                                syncZone: stored.syncZone,
                                syncId: stored.syncId,
                                recordType: stored.recordType,
                                systemFields: item.systemFields,
                                payload: stored.payload,
                                schemaVersion: stored.schemaVersion
                            });
                            storedByKey.set(key, { ...stored, systemFields: item.systemFields });
                        }

                        tracker.skip();

                        if (!isDefined(pending)) {
                            replayed.push(item);
                        }
                    } else {
                        fresh.push(item);
                    }
                }

                if (systemFieldRefreshes.size > 0) {
                    yield* recordRepository.bulkUpsert([...systemFieldRefreshes.values()]);
                }

                if (isNotEmptyArray(replayed)) {
                    yield* replayService.track(replayed, tracker);
                }

                return fresh;
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncApplyIntakeService, SyncApplyIntakeService.make).pipe(
        Layer.provide([SyncPendingRepository.layer, SyncRecordRepository.layer, SyncApplyReplayService.layer])
    );
}
