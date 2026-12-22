import { Db, SyncOutboxOperationEnum, SyncRecordTypeEnum, SyncApplyStateRepository, SyncRecordRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyArray, isRecord } from '@rnw-community/shared';

import { mergeSyncApplyResults } from '../../engine/utils/merge-sync-apply-results.util';
import { SYNC_RECORD_DEFINITIONS } from '../../mapping/constant/sync-record-definitions.constant';
import { SYNC_RECORD_SCHEMA_VERSION } from '../../mapping/constant/sync-record-schema-version.constant';
import { SyncOutboxRepository } from '../../outbox/repository/sync-outbox.repository';
import { SYNC_JSON_UNKNOWN_SCHEMA } from '../constant/sync-json-unknown-schema.constant';
import { SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE } from '../constant/sync-schema-paused.constant';
import { SYNC_WAKE_LIMIT } from '../constant/sync-wake-limit.constant';
import { SyncApplyRepository } from '../repository/sync-apply.repository';
import { SyncPendingRepository } from '../repository/sync-pending.repository';
import { SyncApplyTracker } from '../utils/sync-apply-tracker.util';

import { SyncAccountBalanceRefresher } from './sync-account-balance-refresher.service';
import { SyncApplyIntakeService } from './sync-apply-intake.service';
import { SyncApplyPassService } from './sync-apply-pass.service';
import { SyncDerivedMatcherService } from './sync-derived-matcher.service';
import { SyncEntryHomeService } from './sync-entry-home.service';

import type { SyncRecordDefinitionInterface } from '../../mapping/interface/sync-record-definition.interface';
import type { SyncApplyBatchInterface } from '../interface/sync-apply-batch.interface';
import type { SyncIncomingDeletionInterface } from '../interface/sync-incoming-deletion.interface';
import type { SyncIncomingRecordInterface } from '../interface/sync-incoming-record.interface';
import type { SyncOwnerTransferRetryInterface } from '../interface/sync-owner-transfer-retry.interface';

export class SyncApplyService extends Context.Service<SyncApplyService>()('@budgie/cloud-sync/SyncApplyService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncApplyRepository;
        const pendingRepository = yield* SyncPendingRepository;
        const applyStateRepository = yield* SyncApplyStateRepository;
        const outboxRepository = yield* SyncOutboxRepository;
        const recordRepository = yield* SyncRecordRepository;
        const balanceRefresher = yield* SyncAccountBalanceRefresher;
        const derivedMatcher = yield* SyncDerivedMatcherService;
        const intakeService = yield* SyncApplyIntakeService;
        const passService = yield* SyncApplyPassService;
        const homeService = yield* SyncEntryHomeService;

        const definitionsByRecordType = new Map<string, SyncRecordDefinitionInterface>(
            Object.values(SYNC_RECORD_DEFINITIONS).map(definition => [definition.recordType, definition] as const)
        );

        const enqueueOwnerTransfer = Effect.fnUntraced(function* (linkId: string, zone: string) {
            for (const home of yield* pendingRepository.findFamilyRecords(linkId)) {
                const homeRow = yield* repository.findRow('transactions', home.syncZone, home.syncId);
                if (
                    home.syncZone !== zone &&
                    home.syncId !== linkId &&
                    isDefined(homeRow) &&
                    (yield* repository.hasEntryInZone(homeRow.localRowId, zone))
                ) {
                    yield* outboxRepository.enqueue({
                        recordType: SyncRecordTypeEnum.TRANSACTION,
                        syncZone: home.syncZone,
                        syncId: home.syncId,
                        operation: SyncOutboxOperationEnum.SAVE,
                        changedColumns: '[]'
                    });
                }
            }
        });
        const applyDeletion = Effect.fnUntraced(function* (
            deletion: SyncIncomingDeletionInterface,
            pausedZones: ReadonlySet<string>,
            tracker: SyncApplyTracker
        ) {
            const { zone, recordName, recordType } = deletion;

            if (pausedZones.has(zone)) {
                yield* intakeService.holdPausedDeletion(deletion);
                tracker.skip();

                return;
            }

            const definition = definitionsByRecordType.get(recordType);

            if (isDefined(definition)) {
                const tableName =
                    definition.recordType === SyncRecordTypeEnum.TRANSACTION_LEG ? 'transactions' : definition.parent.tableName;
                const row = yield* repository.findRow(tableName, zone, recordName);

                if (!isDefined(row) && definition.recordType === SyncRecordTypeEnum.TRANSACTION_LEG) {
                    tracker.ownerTransferRetries.push({ linkId: recordName, zone });
                }

                if (isDefined(row)) {
                    if (tableName === 'transactions') {
                        const entryAccountIds = yield* repository.findEntryAccountIds(row.localRowId);
                        const { outerIds, sourceIds } = yield* homeService.release(row.localRowId);

                        tracker.addAccountIds(entryAccountIds);
                        tracker.addLeftMergeIds(outerIds);
                        tracker.addTransactionIds(sourceIds);
                    }

                    yield* repository.deleteRow(tableName, row.localRowId);
                    tracker.addDeleted(recordType, recordName);
                }

                yield* repository.removeOutbox(zone, recordName);
            }

            yield* recordRepository.remove(zone, recordName);
            yield* pendingRepository.removePending(zone, recordName);
        });

        const findPausedZones = pendingRepository.findPausedZones(SYNC_RECORD_SCHEMA_VERSION);

        const applyBatch = Effect.fnUntraced(function* (batch: SyncApplyBatchInterface, tracker: SyncApplyTracker) {
            const pausedZones = new Set((yield* findPausedZones).map(({ syncZone }) => syncZone));
            const fresh = yield* intakeService.intake(batch.records, pausedZones, tracker);

            yield* pendingRepository.removePendingBatch(
                batch.deletions
                    .filter(({ zone }) => !pausedZones.has(zone))
                    .map(({ zone, recordName }) => ({ syncZone: zone, syncId: recordName }))
            );

            yield* passService.process(fresh, tracker);

            for (const deletion of batch.deletions) {
                yield* applyDeletion(deletion, pausedZones, tracker);
            }
        });

        const applyOnce = Effect.fn('SyncApplyService.applyOnce')(
            function* (batch: SyncApplyBatchInterface) {
                const tracker = new SyncApplyTracker();

                yield* applyStateRepository.withoutTriggers(applyBatch(batch, tracker));

                const { accountIds, clearedIds } = yield* homeService.endMerges(tracker.leftMergeIds);
                const settledAccountIds = yield* applyStateRepository.withoutTriggers(
                    homeService.settle([...tracker.transactionIds, ...tracker.leftMergeIds], clearedIds)
                );

                tracker.addAccountIds([...accountIds, ...settledAccountIds]);

                if (isNotEmptyArray(tracker.accountIds)) {
                    yield* balanceRefresher.refresh(tracker.accountIds);
                }

                const merged = yield* derivedMatcher.mergeRecurringSeries(tracker.touchedSyncIds(SyncRecordTypeEnum.RECURRING_SERIES));
                const heldBack = yield* pendingRepository.countPending;
                const pausedZoneRows = yield* findPausedZones;

                return { result: tracker.toResult(heldBack, pausedZoneRows, merged), isCapped: tracker.wakeBudget === 0 };
            },
            effect => Db.transaction(effect)
        );

        const applyWaiting = Effect.fnUntraced(
            function* (rows: Effect.Success<ReturnType<typeof pendingRepository.findPendingByKeys>>) {
                const records: SyncIncomingRecordInterface[] = [];
                const deletions: SyncIncomingDeletionInterface[] = [];

                for (const row of rows) {
                    const raw = yield* Schema.decodeEffect(SYNC_JSON_UNKNOWN_SCHEMA)(row.payload).pipe(Effect.orDie);

                    if (isRecord(raw) && raw['deletion'] === true) {
                        deletions.push({ recordType: row.recordType, recordName: row.syncId, zone: row.syncZone });
                    } else {
                        records.push({ record: raw, systemFields: row.systemFields });
                    }
                }

                yield* pendingRepository.removePendingBatch(rows);

                const applied = yield* applyOnce({ records, deletions });

                for (const { linkId, zone } of applied.result.ownerTransferRetries) {
                    yield* intakeService.holdPausedDeletion({ recordType: SyncRecordTypeEnum.TRANSACTION_LEG, recordName: linkId, zone });
                }

                return applied;
            },
            effect => Db.transaction(effect)
        );

        const drainResolvable = Effect.fnUntraced(function* (first: Effect.Success<ReturnType<typeof applyOnce>>) {
            let { result, isCapped } = first;

            while (isCapped) {
                const lastId = yield* pendingRepository.findLastPendingId;
                const waitingCount = yield* pendingRepository.countPending;
                let afterId = 0;
                let rows = yield* pendingRepository.findResolvablePending(afterId, lastId, SYNC_WAKE_LIMIT);

                isCapped = false;

                while (isNotEmptyArray(rows)) {
                    const applied = yield* applyWaiting(rows);

                    result = mergeSyncApplyResults(result, applied.result);
                    isCapped ||= applied.isCapped;
                    afterId = rows[rows.length - 1].id;
                    rows = yield* pendingRepository.findResolvablePending(afterId, lastId, SYNC_WAKE_LIMIT);
                }

                isCapped &&= (yield* pendingRepository.countPending) < waitingCount;
            }

            return result;
        });

        const apply = Effect.fn('SyncApplyService.apply')(function* (batch: SyncApplyBatchInterface) {
            const result = yield* applyOnce(batch);

            return yield* drainResolvable(result);
        });

        const resume = Effect.fn('SyncApplyService.resume')(function* () {
            const stillPaused = new Set((yield* findPausedZones).map(({ syncZone }) => syncZone));
            const paused = yield* pendingRepository.findPendingByMissingType(SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE);
            const { result } = yield* applyWaiting(paused.filter(({ syncZone }) => !stillPaused.has(syncZone)));

            return yield* drainResolvable({ result, isCapped: true });
        });

        return {
            enqueueOwnerTransfers: Effect.fn('SyncApplyService.enqueueOwnerTransfers')(
                function* (retries: readonly SyncOwnerTransferRetryInterface[]) {
                    for (const { linkId, zone } of retries) {
                        yield* enqueueOwnerTransfer(linkId, zone);
                        yield* pendingRepository.removePausedDeletion(zone, linkId);
                    }
                },
                effect => Db.transaction(effect)
            ),
            apply,
            resume,
            findPausedZones,
            resolveConflict: (record: SyncIncomingRecordInterface) => apply({ records: [record], deletions: [] })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncApplyService, SyncApplyService.make).pipe(
        Layer.provide([
            SyncApplyRepository.layer,
            SyncPendingRepository.layer,
            SyncApplyStateRepository.layer,
            SyncOutboxRepository.layer,
            SyncRecordRepository.layer,
            SyncDerivedMatcherService.layer,
            SyncApplyIntakeService.layer,
            SyncApplyPassService.layer,
            SyncEntryHomeService.layer
        ])
    );
}
