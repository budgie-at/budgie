import {
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SyncOutboxOperationEnum,
    SyncRecordRepository,
    SyncRecordTypeEnum,
    SYNC_MOVED_FROM_MARKER_PREFIX,
    SYNC_MOVED_TO_MARKER_PREFIX,
    TransactionTypeEnum
} from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';

import { getErrorMessage, isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { SYNC_RECORD_SCHEMA_VERSION } from '../../mapping/constant/sync-record-schema-version.constant';
import { SyncReferenceKindEnum } from '../../mapping/enum/sync-reference-kind.enum';
import { deriveTransactionLinkId } from '../../mapping/utils/derive-transaction-link-id.util';
import { isTransferHalf } from '../../mapping/utils/is-transfer-half.util';
import { joinSplitTransactions } from '../../mapping/utils/join-split-transactions.util';
import { SYNC_CHANGED_COLUMNS_SCHEMA } from '../../outbox/constant/sync-changed-columns-schema.constant';
import { SyncOutboxRepository } from '../../outbox/repository/sync-outbox.repository';
import { SYNC_AWAITED_MISSING_RECORD_TYPE } from '../constant/sync-awaited.constant';
import { SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE } from '../constant/sync-schema-paused.constant';
import { SYNC_TABLE_DESCRIPTORS } from '../constant/sync-table-descriptors.constant';
import { SyncApplyRepository } from '../repository/sync-apply.repository';
import { SyncLeavingAccountRepository } from '../repository/sync-leaving-account.repository';
import { SyncPendingRepository } from '../repository/sync-pending.repository';
import { getSyncItemKey } from '../utils/get-sync-item-key.util';
import { stringifySyncJson } from '../utils/stringify-sync-json.util';
import { SyncHeldQueue } from '../utils/sync-held-queue.util';
import { toLocalCells } from '../utils/to-local-cells.util';
import { toStoredSyncApplyItem } from '../utils/to-stored-sync-apply-item.util';

import { SyncApplyUnitService } from './sync-apply-unit.service';
import { SyncZoneMoveService } from './sync-zone-move.service';

import type { SyncRowReferenceInterface } from '../../mapping/interface/sync-row-reference.interface';
import type { SyncApplyItemInterface } from '../interface/sync-apply-item.interface';
import type { SyncApplyQueueInterface } from '../interface/sync-apply-queue.interface';
import type { SyncApplyUnitInterface } from '../interface/sync-apply-unit.interface';
import type { SyncReenqueuedRecordInterface } from '../interface/sync-reenqueued-record.interface';
import type { SyncUnitOutcomeInterface } from '../interface/sync-unit-outcome.interface';
import type { SyncApplyTracker } from '../utils/sync-apply-tracker.util';

export class SyncApplyPassService extends Context.Service<SyncApplyPassService>()('@budgie/cloud-sync/SyncApplyPassService', {
    make: Effect.gen(function* () {
        const repository = yield* SyncApplyRepository;
        const pendingRepository = yield* SyncPendingRepository;
        const leavingAccountRepository = yield* SyncLeavingAccountRepository;
        const outboxRepository = yield* SyncOutboxRepository;
        const recordRepository = yield* SyncRecordRepository;
        const unitService = yield* SyncApplyUnitService;
        const zoneMoveService = yield* SyncZoneMoveService;
        const mergeParentProperty = 'consolidationParentTransactionId';

        const isTransaction = ({ decoded: { recordType } }: SyncApplyItemInterface): boolean =>
            recordType === SyncRecordTypeEnum.TRANSACTION || recordType === SyncRecordTypeEnum.TRANSACTION_LEG;

        const linkMissing = (key: string): SyncRowReferenceInterface => ({
            column: '',
            tableName: 'transactions',
            kind: SyncReferenceKindEnum.SYNC_ID,
            key
        });

        const decodeStored = (rows: readonly { readonly payload: string | null; readonly systemFields: string | null }[]) =>
            Effect.forEach(rows, ({ payload, systemFields }) => Effect.option(toStoredSyncApplyItem(payload ?? '', systemFields))).pipe(
                Effect.map(Arr.getSomes)
            );

        const findSides = ([{ references }]: SyncApplyItemInterface['decoded']['rows']) =>
            references.filter(({ column }) => column === 'fromAccountId' || column === 'toAccountId');

        const asLeg = (item: SyncApplyItemInterface): SyncApplyItemInterface => {
            const { recordName: linkId, rows } = item.decoded;
            const legRows = [{ ...rows[0], references: findSides(rows) }, ...rows.slice(1)];

            return { ...item, decoded: { ...item.decoded, recordType: SyncRecordTypeEnum.TRANSACTION_LEG, linkId, rows: legRows } };
        };

        const isSharedHalf = ({ decoded: { recordType, zone, rows } }: SyncApplyItemInterface): boolean =>
            recordType === SyncRecordTypeEnum.TRANSACTION &&
            zone === HOUSEHOLD_SYNC_ZONE &&
            rows[0].values['type'] === TransactionTypeEnum.TRANSFER &&
            findSides(rows).length === 1;

        const isLeg = ({ decoded }: SyncApplyItemInterface): boolean => decoded.recordType === SyncRecordTypeEnum.TRANSACTION_LEG;

        const hasHome = Effect.fnUntraced(function* (half: SyncApplyItemInterface['decoded'], items: readonly SyncApplyItemInterface[]) {
            const linkId = half.recordName;
            const queued = items.filter(({ decoded }) => decoded.linkId === linkId).map(({ decoded }) => decoded);
            const stored = (yield* repository.findFamilyRecords(linkId)).filter(({ syncId }) => syncId !== linkId);
            const waiting = yield* pendingRepository.findPendingByKeys(
                [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE].flatMap(syncZone => stored.map(({ syncId }) => ({ syncZone, syncId })))
            );
            const unlinked = (yield* decodeStored(waiting)).filter(({ decoded }) => decoded.linkId !== linkId);
            const newer = new Set(
                [...items, ...unlinked].flatMap(({ decoded, movedFrom }) =>
                    [decoded.zone, movedFrom].map(zone => `${zone}|${decoded.recordName}`)
                )
            );
            const homes = [
                ...queued
                    .map(({ zone, recordName }) => ({ syncZone: zone, syncId: recordName, isPending: 1 }))
                    .filter(({ syncId }) => syncId !== linkId),
                ...stored.filter(({ syncZone, syncId }) => !newer.has(`${syncZone}|${syncId}`))
            ];

            if (isEmptyArray(homes)) {
                return false;
            }

            const holders = yield* repository.findTransactionsOfEntries(half.rows.map(({ syncId }) => syncId));
            const halfAccounts = yield* Effect.forEach(findSides(half.rows), ({ key }) =>
                repository.findLocalId('accounts', half.zone, key)
            );

            for (const { syncZone, syncId, isPending } of homes) {
                const pending = yield* repository.findOutbox(syncZone, syncId);
                const row = yield* repository.findRow('transactions', syncZone, syncId);
                const isHolder =
                    holders.includes(syncId) ||
                    halfAccounts.filter(isDefined).some(id => row?.['from_account_id'] === id || row?.['to_account_id'] === id);
                const isReplaced = isDefined(row)
                    ? !isHolder && !isTransferHalf(toLocalCells(SYNC_TABLE_DESCRIPTORS['transactions'], row))
                    : isPending === 0;

                if (pending?.operation === SyncOutboxOperationEnum.DELETE || isDefined(row?.['deleted_at']) || isReplaced) {
                    return false;
                }
            }

            return !queued.some(({ rows }) => isDefined(rows[0].values['deletedAt']));
        });

        const withoutLeftLeg = Effect.fnUntraced(function* (item: SyncApplyItemInterface) {
            const { recordName, legCount, rows } = item.decoded;
            const hasLeft = yield* Effect.forEach(legCount > 0 ? findSides(rows) : [], ({ key }) =>
                leavingAccountRepository.hasLeftTransfer(key, recordName, false)
            );

            return hasLeft.includes(true) ? { ...item, decoded: { ...item.decoded, legCount: 0 } } : item;
        });

        const findReturnedLegs = (items: readonly SyncApplyItemInterface[], family = items) =>
            Effect.forEach(items, item =>
                isSharedHalf(item)
                    ? Effect.map(hasHome(item.decoded, family), isReturned => (isReturned ? asLeg(item) : item))
                    : withoutLeftLeg(item)
            );

        const loadFamilyItems = Effect.fnUntraced(function* (linkId: string, incoming: readonly SyncApplyItemInterface[]) {
            const incomingKeys = new Set(incoming.map(getSyncItemKey));
            const familyRecords = yield* repository.findFamilyRecords(linkId);
            const latestByKey = new Map(
                familyRecords
                    .map(record => [`${record.syncZone}|${record.syncId}`, record] as const)
                    .filter(([key]) => !incomingKeys.has(key))
            );
            const incomingIds = new Set(incoming.flatMap(({ decoded }) => decoded.rows.map(({ syncId }) => syncId)));
            const counterparts = (yield* decodeStored([...latestByKey.values()])).map(item => ({
                ...item,
                decoded: { ...item.decoded, rows: item.decoded.rows.filter((row, index) => index === 0 || !incomingIds.has(row.syncId)) }
            }));

            const returned = yield* findReturnedLegs(counterparts, [...incoming, ...counterparts]);

            return [...incoming, ...returned.filter(({ decoded }) => decoded.linkId === linkId)];
        });

        const findMissingLegAccount = Effect.fnUntraced(function* (family: readonly SyncApplyItemInterface[]) {
            const isHalf = family.some(item => !isLeg(item) && item.decoded.legCount === 0);

            for (const { decoded } of family.filter(item => isHalf && isLeg(item))) {
                const references = decoded.rows.flatMap(row => row.references);

                for (const reference of references.filter(({ tableName }) => tableName === 'accounts')) {
                    const localId = yield* repository.findLocalId(reference.tableName, decoded.zone, reference.key);

                    if (!isDefined(localId)) {
                        return reference;
                    }
                }
            }

            return null;
        });

        const findLocalHome = (linkId: string, legs: readonly SyncApplyItemInterface[]) =>
            repository
                .findTransactionsOfEntries(legs.flatMap(({ decoded }) => decoded.rows.map(({ syncId }) => syncId)))
                .pipe(Effect.map(names => names.find(name => deriveTransactionLinkId(name) === linkId) ?? null));

        const buildUnits = Effect.fnUntraced(function* (queued: readonly SyncApplyItemInterface[]) {
            const items = yield* findReturnedLegs(queued);
            const isSplit = (item: SyncApplyItemInterface): boolean =>
                item.decoded.recordType === SyncRecordTypeEnum.TRANSACTION_LEG || isDefined(item.decoded.linkId);
            const units: SyncApplyUnitInterface[] = items
                .filter(item => !isSplit(item))
                .map(item => ({
                    incoming: [item],
                    sources: [item],
                    decoded: item.decoded,
                    movedTo: item.movedTo,
                    movedFrom: item.movedFrom
                }));
            const incomplete: { readonly item: SyncApplyItemInterface; readonly missing: SyncRowReferenceInterface }[] = [];
            const linkIds = new Set(
                items
                    .filter(isSplit)
                    .map(({ decoded }) => decoded.linkId)
                    .filter(isDefined)
            );

            for (const linkId of linkIds) {
                const linked = items.filter(({ decoded }) => decoded.linkId === linkId);
                const loaded = yield* loadFamilyItems(linkId, linked);
                const missing = yield* findMissingLegAccount(loaded);
                const family = isDefined(missing) ? loaded.filter(item => !isLeg(item)) : loaded;
                const incoming = linked.filter(item => family.includes(item));
                const [home] = joinSplitTransactions(family.map(({ decoded }) => decoded)).joined;
                const isHomeKnown = family.some(({ decoded }) => decoded.recordType === SyncRecordTypeEnum.TRANSACTION);
                const awaited = isDefined(home) || isHomeKnown ? linkId : yield* findLocalHome(linkId, incoming);

                if (isDefined(missing)) {
                    incomplete.push(...linked.filter(isLeg).map(item => ({ item, missing })));
                }

                if (isDefined(home) && isNotEmptyArray(incoming)) {
                    const movedFrom = family.find(({ decoded }) => decoded.recordName === home.recordName)?.movedFrom ?? null;

                    units.push({ incoming, sources: family, decoded: home, movedTo: null, movedFrom });
                } else if (isDefined(awaited)) {
                    incomplete.push(...incoming.map(item => ({ item, missing: linkMissing(awaited) })));
                } else {
                    for (const item of incoming) {
                        units.push({
                            incoming: [item],
                            sources: [item],
                            decoded: { ...item.decoded, recordType: SyncRecordTypeEnum.TRANSACTION, linkId: null, legCount: 0 },
                            movedTo: null,
                            movedFrom: null
                        });
                    }
                }
            }

            return { units, incomplete };
        });

        const inSavepoint = <E, R>(effect: Effect.Effect<SyncUnitOutcomeInterface, E, R>) =>
            repository.savepoint.pipe(
                Effect.andThen(Effect.result(effect)),
                Effect.tap(result =>
                    Result.isSuccess(result) && !isDefined(result.success.missing)
                        ? repository.releaseSavepoint
                        : repository.rollbackSavepoint
                )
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
            yield* pendingRepository.removeAppliedPending(
                unit.sources.map(source => ({ syncZone: source.decoded.zone, syncId: source.decoded.recordName }))
            );
        });

        const keepLocal = Effect.fnUntraced(function* ({
            decoded: { zone, recordName, recordType },
            systemFields
        }: SyncApplyItemInterface) {
            const stored = yield* recordRepository.find(zone, recordName);

            yield* recordRepository.upsert({
                syncZone: zone,
                syncId: recordName,
                recordType,
                systemFields,
                payload: stored?.payload ?? null,
                schemaVersion: SYNC_RECORD_SCHEMA_VERSION
            });
            yield* pendingRepository.removePending(zone, recordName);
        });

        const loadWaiting = Effect.fnUntraced(function* (
            names: ReadonlySet<string>,
            known: ReadonlySet<string>,
            tracker: SyncApplyTracker
        ) {
            const rows = yield* pendingRepository.findPendingWaitingFor([...names], tracker.wakeBudget);

            tracker.wakeBudget -= rows.length;

            return yield* decodeStored(rows.filter(row => !known.has(`${row.syncZone}|${row.syncId}`)));
        });

        const findWaitingMerge = Effect.fnUntraced(function* (name: string, held: SyncHeldQueue) {
            const inQueue = held.findMerge(name);
            const zones = isNotEmptyArray(inQueue) ? [] : [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE];
            const pending = yield* pendingRepository.findPendingByKeys(zones.map(syncZone => ({ syncZone, syncId: name })));
            const stored = yield* decodeStored(pending.filter(({ missingRecordType }) => missingRecordType === 'transactions'));
            const { units } = yield* buildUnits([...inQueue, ...stored]);

            return units.at(0)?.decoded.rows ?? null;
        });

        const holdPending = (item: SyncApplyItemInterface, missingRecordType: string, missingSyncId: string) =>
            pendingRepository.addPending({
                syncZone: item.decoded.zone,
                syncId: item.decoded.recordName,
                recordType: item.decoded.recordType,
                missingRecordType,
                missingSyncId,
                systemFields: item.systemFields,
                payload: item.envelopeJson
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

            if (outcome.isLeft) {
                tracker.leftRecords.push(unit.decoded);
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
            queue: SyncApplyQueueInterface
        ) {
            const unit = yield* zoneMoveService.redirectMovedUnit(rawUnit);
            const attempt = yield* inSavepoint(unitService.applyUnit(unit, queue));

            if (Result.isFailure(attempt)) {
                for (const item of unit.incoming) {
                    held.delete(item);
                    yield* holdPending(item, SYNC_SCHEMA_PAUSED_MISSING_RECORD_TYPE, item.decoded.zone);
                }
                tracker.reject({
                    recordType: unit.decoded.recordType,
                    recordName: unit.decoded.recordName,
                    reason: getErrorMessage(attempt.failure)
                });

                return [];
            }

            const outcome = attempt.success;
            const { missing, isLocalKept } = outcome;

            if (isLocalKept) {
                for (const item of unit.incoming) {
                    held.delete(item);
                    yield* keepLocal(item);
                }
                yield* outboxRepository.enqueue({
                    recordType: unit.decoded.recordType,
                    syncZone: unit.decoded.zone,
                    syncId: unit.decoded.recordName,
                    operation: SyncOutboxOperationEnum.SAVE,
                    changedColumns: '[]'
                });

                return [];
            }

            if (isDefined(missing)) {
                unit.incoming.forEach(item => {
                    held.set(item, missing);
                });

                return [];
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
            decodeStored,
            loadHomelessHalves: Effect.fn('SyncApplyPassService.loadHomelessHalves')(function* (homeNames: readonly string[]) {
                const keys = homeNames.map(name => ({ syncZone: HOUSEHOLD_SYNC_ZONE, syncId: deriveTransactionLinkId(name) }));
                const waiting = new Set((yield* pendingRepository.findPendingByKeys(keys)).map(({ syncId }) => syncId));
                const stored = yield* recordRepository.findByKeys(keys.filter(({ syncId }) => !waiting.has(syncId)));

                return yield* Effect.filter((yield* decodeStored(stored)).filter(isSharedHalf), ({ decoded }) =>
                    Effect.map(hasHome(decoded, []), isHome => !isHome)
                );
            }),
            loadWaitingFor: (names: readonly string[], tracker: SyncApplyTracker) => loadWaiting(new Set(names), new Set(), tracker),
            process: Effect.fn('SyncApplyPassService.process')(function* (
                fresh: readonly SyncApplyItemInterface[],
                tracker: SyncApplyTracker
            ) {
                const held = new SyncHeldQueue();
                const arriving = new Set(fresh.flatMap(({ decoded }) => [decoded.recordName, ...decoded.rows.map(row => row.syncId)]));
                let queue: readonly SyncApplyItemInterface[] = [
                    ...[...fresh].sort((left, right) => Number(isTransaction(left)) - Number(isTransaction(right))),
                    ...(yield* loadWaiting(arriving, new Set(fresh.map(getSyncItemKey)), tracker))
                ];

                let isLastPass = false;

                while (isNotEmptyArray(queue)) {
                    const { units, incomplete } = yield* buildUnits(queue);
                    const named = new Set(isLastPass ? [] : units.flatMap(({ decoded }) => [decoded.recordName, decoded.linkId]));
                    const independent: SyncApplyUnitInterface[] = [];
                    const arrivals = new Set<string>();
                    const applyQueue: SyncApplyQueueInterface = {
                        isFetching: tracker.isFetching,
                        isArriving: name => arriving.has(name),
                        heldFor: names => held.findWaitingFor(names),
                        findWaitingMerge: isLastPass ? name => findWaitingMerge(name, held) : () => Effect.succeed(null)
                    };

                    incomplete.forEach(({ item, missing }) => {
                        held.set(item, missing);
                    });

                    for (const unit of units) {
                        const merge = unit.decoded.rows[0].references.find(
                            ({ column, key }) => column === mergeParentProperty && named.has(key)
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
                        const arrived = yield* applyUnit(unit, held, tracker, applyQueue);

                        arrived.forEach(name => {
                            arrivals.add(name);
                            arriving.delete(name);
                        });
                    }

                    if (arrivals.size > 0) {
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
                    yield* holdPending(
                        item,
                        missing.isAwaited === true ? SYNC_AWAITED_MISSING_RECORD_TYPE : missing.tableName,
                        missing.key
                    );
                }
            })
        };
    })
}) {
    static readonly layer = Layer.effect(SyncApplyPassService, SyncApplyPassService.make).pipe(
        Layer.provide([
            SyncApplyRepository.layer,
            SyncPendingRepository.layer,
            SyncLeavingAccountRepository.layer,
            SyncOutboxRepository.layer,
            SyncRecordRepository.layer,
            SyncApplyUnitService.layer,
            SyncZoneMoveService.layer
        ])
    );
}
