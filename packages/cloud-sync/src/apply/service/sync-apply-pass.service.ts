import {
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SyncOutboxOperationEnum,
    SyncRecordRepository,
    SYNC_MOVED_FROM_MARKER_PREFIX,
    SYNC_MOVED_TO_MARKER_PREFIX
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';

import { getErrorMessage, isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { SYNC_RECORD_SCHEMA_VERSION } from '../../mapping/constant/sync-record-schema-version.constant';
import { SyncReferenceKindEnum } from '../../mapping/enum/sync-reference-kind.enum';
import { SYNC_CHANGED_COLUMNS_SCHEMA } from '../../outbox/constant/sync-changed-columns-schema.constant';
import { SyncOutboxRepository } from '../../outbox/repository/sync-outbox.repository';
import { SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE } from '../constant/sync-schema-paused.constant';
import { SyncApplyRepository } from '../repository/sync-apply.repository';
import { SyncPendingRepository } from '../repository/sync-pending.repository';
import { getSyncItemKey } from '../utils/get-sync-item-key.util';
import { stringifySyncJson } from '../utils/stringify-sync-json.util';
import { SyncHeldQueue } from '../utils/sync-held-queue.util';
import { toStoredSyncApplyItem } from '../utils/to-stored-sync-apply-item.util';

import { SyncApplyUnitBuilderService } from './sync-apply-unit-builder.service';
import { SyncApplyUnitService } from './sync-apply-unit.service';
import { SyncUnitRelocationService } from './sync-unit-relocation.service';

import type { SyncRowReferenceInterface } from '../../mapping/interface/sync-row-reference.interface';
import type { SyncApplyItemInterface } from '../interface/sync-apply-item.interface';
import type { SyncApplyUnitInterface } from '../interface/sync-apply-unit.interface';
import type { SyncReenqueuedRecordInterface } from '../interface/sync-reenqueued-record.interface';
import type { SyncUnitOutcomeInterface } from '../interface/sync-unit-outcome.interface';
import type { SyncApplyTracker } from '../utils/sync-apply-tracker.util';

export class SyncApplyPassService extends Context.Service<SyncApplyPassService>()('@budgie/cloud-sync/SyncApplyPassService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncApplyRepository;
        const pendingRepository = yield* SyncPendingRepository;
        const outboxRepository = yield* SyncOutboxRepository;
        const recordRepository = yield* SyncRecordRepository;
        const unitService = yield* SyncApplyUnitService;
        const relocationService = yield* SyncUnitRelocationService;
        const mergeParentProperty = 'consolidationParentTransactionId';
        const unitBuilder = yield* SyncApplyUnitBuilderService;

        const linkMissing = (item: SyncApplyItemInterface): SyncRowReferenceInterface => ({
            column: '',
            tableName: 'transactions',
            kind: SyncReferenceKindEnum.SYNC_ID,
            key: item.decoded.linkId ?? item.decoded.recordName
        });

        const inSavepoint = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
            repository.savepoint.pipe(
                Effect.andThen(Effect.result(effect)),
                Effect.tap(result => (Result.isSuccess(result) ? repository.releaseSavepoint : repository.rollbackSavepoint))
            );

        const persistApplied = Effect.fnUntraced(function* (unit: SyncApplyUnitInterface) {
            yield* recordRepository.bulkUpsert(
                unit.sources.map(source => ({
                    syncZone: source.decoded.zone,
                    syncId: source.decoded.recordName,
                    recordType: source.decoded.recordType,
                    systemFields: source.systemFields,
                    payload: source.envelopeJson,
                    schemaVersion: SYNC_RECORD_SCHEMA_VERSION
                }))
            );
            yield* pendingRepository.removePendingBatch(
                unit.sources.map(source => ({ syncZone: source.decoded.zone, syncId: source.decoded.recordName }))
            );
        });

        const decodePending = Effect.fnUntraced(function* (
            rows: Effect.Success<ReturnType<typeof pendingRepository.findPendingByKeys>>,
            known: ReadonlySet<string>
        ) {
            const items: SyncApplyItemInterface[] = [];

            for (const row of rows) {
                if (!known.has(`${row.syncZone}|${row.syncId}`)) {
                    const item = yield* Effect.result(toStoredSyncApplyItem(row.payload, row.systemFields));

                    if (Result.isSuccess(item)) {
                        items.push(item.success);
                    }
                }
            }

            return items;
        });

        const loadWaiting = Effect.fnUntraced(function* (
            names: ReadonlySet<string>,
            known: ReadonlySet<string>,
            tracker: SyncApplyTracker
        ) {
            const rows = yield* pendingRepository.findPendingWaitingFor([...names], tracker.wakeBudget);

            tracker.spendWakeBudget(rows.length);

            return yield* decodePending(rows, known);
        });

        const findWaitingMerge = Effect.fnUntraced(function* (name: string, held: SyncHeldQueue) {
            const inQueue = held.findMerge(name);
            const zones = isNotEmptyArray(inQueue) ? [] : [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE];
            const pending = yield* pendingRepository.findPendingByKeys(zones.map(syncZone => ({ syncZone, syncId: name })));
            const stored = yield* decodePending(
                pending.filter(({ missingRecordType }) => missingRecordType === 'transactions'),
                new Set()
            );
            const { units } = yield* unitBuilder.build([...inQueue, ...stored]);

            return units.at(0)?.decoded.rows ?? null;
        });

        const decideOutbox = Effect.fnUntraced(function* (decision: SyncReenqueuedRecordInterface) {
            const pending = yield* repository.findOutbox(decision.syncZone, decision.syncId);
            const existingColumns = isDefined(pending)
                ? yield* Schema.decodeEffect(SYNC_CHANGED_COLUMNS_SCHEMA)(pending.changedColumns).pipe(Effect.orDie)
                : [];
            const keptColumns = [
                ...decision.changedColumns,
                ...existingColumns.filter(
                    column => column.startsWith(SYNC_MOVED_FROM_MARKER_PREFIX) || column.startsWith(SYNC_MOVED_TO_MARKER_PREFIX)
                )
            ];

            if (isEmptyArray(keptColumns)) {
                yield* repository.removeOutbox(decision.syncZone, decision.syncId);
            } else {
                const changedColumns = yield* stringifySyncJson(keptColumns);

                yield* isDefined(pending)
                    ? outboxRepository.replaceChangedColumns(decision.syncZone, decision.syncId, changedColumns)
                    : outboxRepository.enqueue({
                          recordType: decision.recordType,
                          syncZone: decision.syncZone,
                          syncId: decision.syncId,
                          operation: SyncOutboxOperationEnum.SAVE,
                          changedColumns
                      });
            }
        });

        const trackOutcome = Effect.fnUntraced(function* (
            unit: SyncApplyUnitInterface,
            outcome: SyncUnitOutcomeInterface,
            tracker: SyncApplyTracker
        ) {
            if (outcome.isWritten) {
                tracker.addTouched(unit.decoded.recordType, unit.decoded.recordName, outcome.touchedRows);
                tracker.addAccountIds(outcome.accountIds);
            }

            tracker.addLeftMergeIds(outcome.leftMergeIds);
            tracker.addTransactionIds([outcome.localId].filter(isDefined));

            if (isDefined(outcome.keptColumns)) {
                const decision = {
                    recordType: unit.decoded.recordType,
                    syncZone: unit.decoded.zone,
                    syncId: unit.decoded.recordName,
                    changedColumns: outcome.keptColumns
                };

                yield* decideOutbox(decision);
                tracker.decideOutbox(decision);
            }
        });

        const applyUnit = Effect.fnUntraced(function* (
            rawUnit: SyncApplyUnitInterface,
            held: SyncHeldQueue,
            tracker: SyncApplyTracker,
            isLastPass: boolean
        ) {
            const unit = yield* relocationService.redirect(rawUnit);
            const attempt = yield* inSavepoint(
                unitService.applyUnit(
                    unit,
                    names => held.findWaitingFor(names),
                    name => (isLastPass ? findWaitingMerge(name, held) : Effect.succeed(null))
                )
            );

            if (Result.isFailure(attempt)) {
                for (const item of unit.incoming) {
                    held.delete(item);
                    yield* pendingRepository.addPending({
                        syncZone: item.decoded.zone,
                        syncId: item.decoded.recordName,
                        recordType: item.decoded.recordType,
                        missingRecordType: SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE,
                        missingSyncId: item.decoded.zone,
                        systemFields: item.systemFields,
                        payload: item.envelopeJson
                    });
                }
                tracker.reject({
                    recordType: unit.decoded.recordType,
                    recordName: unit.decoded.recordName,
                    reason: getErrorMessage(attempt.failure)
                });

                return null;
            }

            const outcome = attempt.success;
            const { missing } = outcome;

            if (isDefined(missing)) {
                unit.incoming.forEach(item => {
                    held.set(item, missing);
                });

                return null;
            }

            yield* persistApplied(unit);

            unit.sources.forEach(source => {
                held.delete(source);
            });
            const arrivals = [
                ...unit.sources.map(source => source.decoded.recordName),
                ...unit.decoded.rows.map(row => row.syncId),
                ...outcome.touchedRows.map(([, syncId]) => syncId),
                unit.decoded.recordName,
                unit.decoded.linkId
            ].filter(isDefined);

            yield* trackOutcome(unit, outcome, tracker);

            return arrivals;
        });

        return {
            process: Effect.fn('SyncApplyPassService.process')(function* (
                fresh: readonly SyncApplyItemInterface[],
                tracker: SyncApplyTracker
            ) {
                const held = new SyncHeldQueue();
                const received = new Set(fresh.flatMap(({ decoded }) => [decoded.recordName, ...decoded.rows.map(row => row.syncId)]));
                let queue: readonly SyncApplyItemInterface[] = [
                    ...fresh,
                    ...(yield* loadWaiting(received, new Set(fresh.map(getSyncItemKey)), tracker))
                ];

                let isLastPass = false;

                while (isNotEmptyArray(queue)) {
                    const { units, incomplete } = yield* unitBuilder.build(queue);
                    const arrivals = new Set<string>();
                    const named = new Set(units.flatMap(({ decoded }) => [decoded.recordName, decoded.linkId]));
                    const independent: SyncApplyUnitInterface[] = [];
                    const isDirect = !isLastPass;
                    let isProgressed = false;

                    incomplete.forEach(item => {
                        held.set(item, linkMissing(item));
                    });

                    for (const unit of units) {
                        const merge = unit.decoded.rows[0].references.find(
                            ({ column, key }) => isDirect && column === mergeParentProperty && named.has(key)
                        );

                        if (isDefined(merge)) {
                            unit.incoming.forEach(item => {
                                held.set(item, merge);
                            });
                        } else {
                            independent.push(unit);
                        }
                    }

                    for (const unit of independent) {
                        const arrived = yield* applyUnit(unit, held, tracker, isLastPass);

                        arrived?.forEach(name => {
                            arrivals.add(name);
                        });
                        isProgressed ||= isDefined(arrived);
                    }

                    if (isProgressed) {
                        const { woken, knownKeys } = held.pullWokenFromArrivals(arrivals);
                        const waiting = yield* loadWaiting(arrivals, knownKeys, tracker);
                        const wokenFromLinks = held.pullWokenForLinks([...woken, ...waiting]);

                        queue = [...woken, ...wokenFromLinks, ...waiting];
                    } else {
                        queue = [];
                    }

                    isLastPass = !isLastPass && isEmptyArray(queue);

                    if (isLastPass) {
                        const { sources, mergeNames } = held.pullSeparable();
                        const known = new Set([...sources, ...[...held.values].map(({ item }) => item)].map(getSyncItemKey));

                        queue = [...sources, ...(yield* loadWaiting(mergeNames, known, tracker))];
                    }
                }

                for (const { item, missing } of held.values) {
                    yield* pendingRepository.addPending({
                        syncZone: item.decoded.zone,
                        syncId: item.decoded.recordName,
                        recordType: item.decoded.recordType,
                        missingRecordType: missing.tableName,
                        missingSyncId: missing.key,
                        systemFields: item.systemFields,
                        payload: item.envelopeJson
                    });
                }
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncApplyPassService, SyncApplyPassService.make).pipe(
        Layer.provide([
            SyncApplyRepository.layer,
            SyncPendingRepository.layer,
            SyncOutboxRepository.layer,
            SyncRecordRepository.layer,
            SyncApplyUnitService.layer,
            SyncUnitRelocationService.layer,
            SyncApplyUnitBuilderService.layer
        ])
    );
}
