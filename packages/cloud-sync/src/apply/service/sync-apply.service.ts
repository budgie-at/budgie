import {
    Db,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SYNC_DELETED_RECORD_TYPE,
    SyncRecordTypeEnum,
    SyncApplyStateRepository,
    SyncRecordRepository
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Predicate from 'effect/Predicate';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';

import { isDefined, isEmptyArray, isNotEmptyArray, isNotEmptyString, isNumber, isRecord, isString } from '@rnw-community/shared';

import { mergeSyncApplyResults } from '../../engine/utils/merge-sync-apply-results.util';
import { SYNC_MOVED_TO_FIELD } from '../../mapping/constant/sync-moved-fields.constant';
import { SYNC_RECORD_DEFINITIONS } from '../../mapping/constant/sync-record-definitions.constant';
import { SYNC_RECORD_SCHEMA_VERSION } from '../../mapping/constant/sync-record-schema-version.constant';
import { SyncReferenceKindEnum } from '../../mapping/enum/sync-reference-kind.enum';
import { SyncOutboxRepository } from '../../outbox/repository/sync-outbox.repository';
import { SYNC_AWAITED_MISSING_RECORD_TYPE } from '../constant/sync-awaited.constant';
import { SYNC_JSON_UNKNOWN_SCHEMA } from '../constant/sync-json-unknown-schema.constant';
import { SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE } from '../constant/sync-schema-paused.constant';
import { SYNC_WAKE_LIMIT } from '../constant/sync-wake-limit.constant';
import { SyncApplyRepository } from '../repository/sync-apply.repository';
import { SyncLeavingAccountRepository } from '../repository/sync-leaving-account.repository';
import { SyncPendingRepository } from '../repository/sync-pending.repository';
import { getSyncItemKey } from '../utils/get-sync-item-key.util';
import { omitStaleMovedTo } from '../utils/omit-stale-moved-to.util';
import { readMovedField } from '../utils/read-moved-field.util';
import { readStoredMovedTo } from '../utils/read-stored-moved-to.util';
import { stringifySyncJson } from '../utils/stringify-sync-json.util';
import { SyncApplyTracker } from '../utils/sync-apply-tracker.util';
import { toSyncApplyItem } from '../utils/to-sync-apply-item.util';

import { SyncAccountBalanceRefresher } from './sync-account-balance-refresher.service';
import { SyncApplyPassService } from './sync-apply-pass.service';
import { SyncChildApplyService } from './sync-child-apply.service';
import { SyncDerivedMatcherService } from './sync-derived-matcher.service';
import { SyncEntryApplyService } from './sync-entry-apply.service';
import { SyncEntryEditService } from './sync-entry-edit.service';
import { SyncMergeService } from './sync-merge.service';

import type { CloudSyncEnvelopeInterface } from '../../engine/interface/cloud-sync-envelope.interface';
import type { SyncRecordDefinitionInterface } from '../../mapping/interface/sync-record-definition.interface';
import type { SyncApplyBatchInterface } from '../interface/sync-apply-batch.interface';
import type { SyncApplyItemInterface } from '../interface/sync-apply-item.interface';
import type { SyncApplyResultInterface } from '../interface/sync-apply-result.interface';
import type { SyncIncomingDeletionInterface } from '../interface/sync-incoming-deletion.interface';
import type { SyncIncomingRecordInterface } from '../interface/sync-incoming-record.interface';
import type { SyncLocalRowInterface } from '../interface/sync-local-row.interface';
import type { SyncOwnerTransferRetryInterface } from '../interface/sync-owner-transfer-retry.interface';
import type { SyncRecordCreateEntityInterface } from '@budgie/contracts';

export class SyncApplyService extends Context.Service<SyncApplyService>()('@budgie/cloud-sync/SyncApplyService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncApplyRepository;
        const leaving = yield* SyncLeavingAccountRepository;
        const pendingRepository = yield* SyncPendingRepository;
        const applyStateRepository = yield* SyncApplyStateRepository;
        const outboxRepository = yield* SyncOutboxRepository;
        const recordRepository = yield* SyncRecordRepository;
        const balanceRefresher = yield* SyncAccountBalanceRefresher;
        const derivedMatcher = yield* SyncDerivedMatcherService;
        const childApplyService = yield* SyncChildApplyService;
        const passService = yield* SyncApplyPassService;
        const mergeService = yield* SyncMergeService;
        const entryApplyService = yield* SyncEntryApplyService;
        const entryEditService = yield* SyncEntryEditService;

        const definitionsByRecordType = new Map<string, SyncRecordDefinitionInterface>(
            Object.values(SYNC_RECORD_DEFINITIONS).map(definition => [definition.recordType, definition] as const)
        );

        const readZone = (raw: unknown): string => (isRecord(raw) && isString(raw['zone']) ? raw['zone'] : '');

        const holdRecord = (
            payload: string,
            systemFields: string | null,
            record: Pick<SyncIncomingDeletionInterface, 'recordName' | 'recordType' | 'zone'>,
            missingRecordType = SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE
        ) =>
            pendingRepository.addPending({
                syncZone: record.zone,
                syncId: record.recordName,
                recordType: record.recordType,
                missingRecordType,
                missingSyncId: record.zone,
                systemFields,
                payload
            });

        const holdDeletion = Effect.fnUntraced(function* (
            deletion: SyncIncomingDeletionInterface,
            missingRecordType: string = SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE
        ) {
            const { zone, recordName, recordType } = deletion;
            const payload = yield* stringifySyncJson({ deletion: true, recordType, recordName, zone });

            yield* holdRecord(payload, null, deletion, missingRecordType);
        });

        const trackReplayed = Effect.fnUntraced(function* (items: readonly SyncApplyItemInterface[], tracker: SyncApplyTracker) {
            const replayed = items.map(({ decoded }) => decoded);
            const homes = replayed.filter(({ recordType }) => recordType === SyncRecordTypeEnum.TRANSACTION);
            const homeLinkIds = new Set(homes.map(({ linkId }) => linkId));
            const findLocalIds = (tableName: string, records: typeof replayed) =>
                Effect.forEach(records, ({ zone, recordName }) =>
                    childApplyService.resolveReference(
                        { column: '', tableName, kind: SyncReferenceKindEnum.SYNC_ID, key: recordName },
                        zone,
                        new Map()
                    )
                ).pipe(Effect.map(ids => ids.filter(isDefined)));
            const accountIds = yield* findLocalIds(
                'accounts',
                replayed.filter(({ recordType }) => recordType === SyncRecordTypeEnum.ACCOUNT)
            );
            const transactionIds = yield* findLocalIds('transactions', [
                ...homes,
                ...replayed.filter(
                    ({ recordType, linkId }) => recordType === SyncRecordTypeEnum.TRANSACTION_LEG && !homeLinkIds.has(linkId)
                )
            ]);
            const rows = yield* repository.findTransactionAccounts(transactionIds);

            tracker.replay(
                rows.map(({ syncId }) => syncId),
                [...accountIds, ...rows.map(({ accountId }) => accountId)].filter(isDefined)
            );
        });

        const intakeBatch = Effect.fnUntraced(function* (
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

                        yield* holdRecord(payload, incoming.systemFields, {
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
                        yield* holdRecord(item.envelopeJson, item.systemFields, item.decoded);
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
            const storedByKey = new Map<string, (typeof storedRows)[number]>(storedRows.map(row => [`${row.syncZone}|${row.syncId}`, row]));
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
                yield* trackReplayed(replayed, tracker);
            }

            return fresh;
        });

        const enqueueOwnerTransfer = Effect.fnUntraced(function* (linkId: string, zone: string) {
            for (const home of yield* repository.findFamilyRecords(linkId)) {
                const homeRow = yield* repository.findRow('transactions', home.syncZone, home.syncId);
                if (
                    home.syncZone !== zone &&
                    home.syncId !== linkId &&
                    isDefined(homeRow) &&
                    (yield* repository.hasEntryInZone(homeRow.localRowId, zone))
                ) {
                    yield* outboxRepository.enqueueTransactionSaves([home]);
                }
            }
        });

        const applyMovedAgain = Effect.fnUntraced(function* (accountId: number, accountSyncId: string, tracker: SyncApplyTracker) {
            const moved = yield* mergeService.forgetMovedFromAccount(accountId, accountSyncId);

            if (isEmptyArray(moved)) {
                return;
            }

            const items = yield* passService.decodeStored(moved);

            yield* passService.process(items, tracker);
        });

        const removeRow = Effect.fnUntraced(function* (
            tableName: string,
            row: SyncLocalRowInterface | null,
            { zone, recordName, recordType }: SyncIncomingDeletionInterface,
            tracker: SyncApplyTracker
        ) {
            if (!isDefined(row)) {
                return;
            }

            if (tableName === 'transactions' || tableName === 'accounts') {
                yield* entryEditService.holdEdits(tableName, row.localRowId);
            }

            if (tableName === 'transactions') {
                const { accountIds, outerIds, sourceIds } = yield* mergeService.release(row.localRowId, recordName, zone);

                tracker.addAccountIds(accountIds);
                tracker.addLeftMergeIds(outerIds);
                tracker.addTransactionIds(sourceIds);
            }

            const applyMoved = tableName === 'accounts' ? applyMovedAgain(row.localRowId, recordName, tracker) : Effect.void;

            yield* applyMoved;

            const released = yield* mergeService.releaseCascades(tableName, row.localRowId, recordName);

            tracker.addAccountIds(released.accountIds);
            tracker.addTransactionIds(released.transactionIds);
            yield* applyMoved;

            tracker.addAccountIds([row['debt_account_id']].filter(isNumber));
            yield* repository.deleteRow(tableName, row.localRowId);
            tracker.addDeleted(recordType, recordName);
        });

        const removeLeftRecords = Effect.fnUntraced(function* (tracker: SyncApplyTracker) {
            for (const record of tracker.leftRecords) {
                const { tableName } = SYNC_RECORD_DEFINITIONS[record.recordType].parent;

                const row = yield* repository.findRow(tableName, record.zone, record.recordName);

                yield* removeRow(tableName, row, record, tracker);
                yield* repository.removeOutbox(record.zone, record.recordName);
            }
        });

        const applyDeletion = Effect.fnUntraced(function* (
            deletion: SyncIncomingDeletionInterface,
            pausedZones: ReadonlySet<string>,
            tracker: SyncApplyTracker
        ) {
            const { zone, recordName, recordType } = deletion;

            if (pausedZones.has(zone)) {
                yield* holdDeletion(deletion);
                tracker.skip();

                return;
            }

            const definition = definitionsByRecordType.get(recordType);

            if (isDefined(definition)) {
                const tableName =
                    definition.recordType === SyncRecordTypeEnum.TRANSACTION_LEG ? 'transactions' : definition.parent.tableName;
                const row = yield* repository.findRow(tableName, zone, recordName);

                if (tableName === 'accounts' && isDefined(row) && zone === PERSONAL_SYNC_ZONE) {
                    const movedIds = yield* mergeService.prepareAccountDeletion(row.localRowId, tracker.isFetching);

                    if (!isDefined(movedIds)) {
                        yield* holdDeletion(deletion, SYNC_AWAITED_MISSING_RECORD_TYPE);

                        return;
                    }

                    tracker.addTransactionIds(movedIds);
                }

                if (!isDefined(row)) {
                    const stored = yield* recordRepository.find(zone, recordName);

                    if ([recordType, stored?.recordType].includes(SyncRecordTypeEnum.TRANSACTION_LEG)) {
                        tracker.ownerTransferRetries.push({ linkId: recordName, zone });
                    }
                }

                if (tableName === 'transactions') {
                    yield* recordRepository.keepDeletedHalf(zone, recordName);
                    yield* entryApplyService.forgetCopiesOf(recordName, zone);
                }

                yield* removeRow(tableName, row, deletion, tracker);
                yield* repository.removeOutbox(zone, recordName);

                const personalRow =
                    zone === HOUSEHOLD_SYNC_ZONE ? yield* repository.findRow(tableName, PERSONAL_SYNC_ZONE, recordName) : null;

                if (isDefined(personalRow) || (tableName === 'accounts' && zone === PERSONAL_SYNC_ZONE && !isDefined(row))) {
                    yield* recordRepository.upsert({ syncZone: zone, syncId: recordName, recordType: SYNC_DELETED_RECORD_TYPE });
                }
            }

            yield* recordRepository.markDeleted([{ syncZone: zone, syncId: recordName }]);
            yield* pendingRepository.removePending(zone, recordName);
        });

        const findPausedZones = pendingRepository.findPausedZones(SYNC_RECORD_SCHEMA_VERSION);

        const applyBatch = Effect.fnUntraced(function* (batch: SyncApplyBatchInterface, tracker: SyncApplyTracker) {
            const pausedZones = new Set((yield* findPausedZones).map(({ syncZone }) => syncZone));
            const fresh = yield* intakeBatch(batch.records, pausedZones, tracker);

            const deletions = batch.deletions.filter(({ zone }) => !pausedZones.has(zone));

            yield* pendingRepository.removePendingBatch(deletions.map(({ zone, recordName }) => ({ syncZone: zone, syncId: recordName })));

            yield* passService.process(fresh, tracker);
            const waiting = yield* passService.loadWaitingFor(
                deletions.map(({ recordName }) => recordName),
                tracker
            );

            for (const deletion of batch.deletions) {
                yield* applyDeletion(deletion, pausedZones, tracker);
            }

            yield* passService.process(waiting, tracker);
            yield* removeLeftRecords(tracker);
            const halves = yield* passService.loadHomelessHalves([
                ...[...deletions, ...tracker.leftRecords].map(({ recordName }) => recordName),
                ...tracker.touchedSyncIds(SyncRecordTypeEnum.TRANSACTION)
            ]);

            yield* passService.process(halves, tracker);
        });

        const applyOnce = Effect.fn('SyncApplyService.applyOnce')(
            function* (batch: SyncApplyBatchInterface, isFetching: boolean) {
                const tracker = new SyncApplyTracker(isFetching);

                yield* applyStateRepository.withoutTriggers(applyBatch(batch, tracker));

                const accountIds = yield* mergeService.endMerges(tracker.leftMergeIds);
                const settledAccountIds = yield* applyStateRepository.withoutTriggers(
                    mergeService.settle([...tracker.transactionIds, ...tracker.leftMergeIds])
                );

                yield* outboxRepository.removeSavesOfLeftovers;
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
            function* (rows: Effect.Success<typeof pendingRepository.findStaleMoves>, isFetching: boolean) {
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

                const applied = yield* applyOnce({ records, deletions }, isFetching);

                for (const { linkId, zone } of applied.result.ownerTransferRetries) {
                    yield* holdDeletion({ recordType: SyncRecordTypeEnum.TRANSACTION_LEG, recordName: linkId, zone });
                }

                return applied;
            },
            effect => Db.transaction(effect)
        );

        const drainResolvable = Effect.fnUntraced(function* (first: Effect.Success<ReturnType<typeof applyOnce>>, isFetching: boolean) {
            let { result, isCapped } = first;

            while (isCapped) {
                const lastId = yield* pendingRepository.findLastPendingId;
                const waitingCount = yield* pendingRepository.countPending;
                let afterId = 0;
                let rows = yield* pendingRepository.findResolvablePending(afterId, lastId, SYNC_WAKE_LIMIT);

                isCapped = false;

                while (isNotEmptyArray(rows)) {
                    const applied = yield* applyWaiting(rows, isFetching);

                    result = mergeSyncApplyResults(result, applied.result);
                    isCapped ||= applied.isCapped;
                    afterId = rows[rows.length - 1].id;
                    rows = yield* pendingRepository.findResolvablePending(afterId, lastId, SYNC_WAKE_LIMIT);
                }

                isCapped &&= (yield* pendingRepository.countPending) < waitingCount;
            }

            return result;
        });

        const apply = Effect.fn('SyncApplyService.apply')(function* (batch: SyncApplyBatchInterface, isFetching: boolean = false) {
            const result = yield* applyOnce(batch, isFetching);

            return yield* drainResolvable(result, isFetching);
        });

        const resume = Effect.fn('SyncApplyService.resume')(function* () {
            const stillPaused = new Set((yield* findPausedZones).map(({ syncZone }) => syncZone));
            const paused = (yield* pendingRepository.findSchemaPaused).filter(({ syncZone }) => !stillPaused.has(syncZone));
            const staleMoves = stillPaused.size === 0 ? yield* pendingRepository.findStaleMoves : [];
            const { result } = yield* applyWaiting([...paused, ...staleMoves], true);

            return yield* drainResolvable({ result, isCapped: true }, true);
        });

        const editCursors = new Map<string, number>();
        const isDelivered = Effect.fnUntraced(function* (record: CloudSyncEnvelopeInterface) {
            const payload = yield* leaving.findDeliveredPayload(record.zone, record.recordName);
            const stored = Option.getOrNull(Schema.decodeOption(SYNC_JSON_UNKNOWN_SCHEMA)(payload ?? ''));

            return Equal.equals(stored, omitStaleMovedTo(record));
        });

        const applyAwaited = Effect.fn('SyncApplyService.applyAwaited')(function* <E, R>(
            syncZones: readonly string[],
            onApplied: (result: SyncApplyResultInterface) => Effect.Effect<void, E, R>,
            readDestinations?: (
                labels: readonly string[],
                syncId: string,
                isPersonalOnly: boolean
            ) => Effect.Effect<readonly CloudSyncEnvelopeInterface[] | null>
        ) {
            yield* pendingRepository.awaitGoneMoves(syncZones);

            const lastId = yield* pendingRepository.findLastPendingId;
            let afterId = 0;
            let rows = yield* pendingRepository.findAwaited(syncZones, afterId, lastId, SYNC_WAKE_LIMIT);

            while (isNotEmptyArray(rows)) {
                const applied = yield* applyWaiting(rows, false);
                const result = yield* drainResolvable(applied, false);

                yield* onApplied(result);
                afterId = rows[rows.length - 1].id;
                rows = yield* pendingRepository.findAwaited(syncZones, afterId, lastId, SYNC_WAKE_LIMIT);
            }

            const cursor = syncZones.join('|');
            const edits = yield* leaving.advanceEdits(syncZones, editCursors.get(cursor) ?? 0);

            if (!isDefined(readDestinations)) {
                return;
            }

            for (const edit of edits) {
                editCursors.set(cursor, edit.id);
                const { destination, isAccountDeleted, isPersonalOnly } = edit;
                const labels = isAccountDeleted === 1 && isPersonalOnly === 0 ? [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE] : [destination];
                const live = yield* readDestinations(labels, edit.syncId, isPersonalOnly === 1);

                if (!isDefined(live)) {
                    break;
                }
                if ((yield* Effect.forEach(live, isDelivered)).every(Boolean)) {
                    yield* leaving.discardEdit(edit.syncId, edit.payload);
                }
            }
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
            applyAwaited,
            findPausedZones,
            resolveConflict: (incoming: SyncIncomingRecordInterface) =>
                apply(
                    { records: [incoming], deletions: [] },
                    isNotEmptyString(readMovedField(omitStaleMovedTo(incoming.record), SYNC_MOVED_TO_FIELD))
                )
        };
    })
}) {
    static readonly layer = Layer.effect(SyncApplyService, SyncApplyService.make).pipe(
        Layer.provide([
            SyncApplyRepository.layer,
            SyncLeavingAccountRepository.layer,
            SyncPendingRepository.layer,
            SyncApplyStateRepository.layer,
            SyncOutboxRepository.layer,
            SyncRecordRepository.layer,
            SyncDerivedMatcherService.layer,
            SyncChildApplyService.layer,
            SyncApplyPassService.layer,
            SyncMergeService.layer,
            SyncEntryEditService.layer,
            SyncEntryApplyService.layer
        ])
    );
}
