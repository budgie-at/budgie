import {
    Db,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SYNC_MOVED_FROM_MARKER_PREFIX,
    YIELD_TO_UI,
    SyncOutboxOperationEnum,
    SyncRecordRepository,
    SyncRecordTypeEnum,
    SyncResetRepository
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isNotEmptyArray } from '@rnw-community/shared';

import { SyncPendingRepository } from '../../apply/repository/sync-pending.repository';
import { SyncApplyService } from '../../apply/service/sync-apply.service';
import { stringifySyncJson } from '../../apply/utils/stringify-sync-json.util';
import { SYNC_RECORD_DEFINITIONS } from '../../mapping/constant/sync-record-definitions.constant';
import { SYNC_RECORD_SCHEMA_VERSION } from '../../mapping/constant/sync-record-schema-version.constant';
import { SyncOutboxRepository } from '../../outbox/repository/sync-outbox.repository';
import { HouseholdShareRepository } from '../../share/repository/household-share.repository';
import { HouseholdZoneMoveService } from '../../share/service/household-zone-move.service';

import type { SyncApplyResultInterface } from '../../apply/interface/sync-apply-result.interface';
import type { SyncIncomingDeletionInterface } from '../../apply/interface/sync-incoming-deletion.interface';

export class SyncRestoreReconciliationService extends Context.Service<SyncRestoreReconciliationService>()(
    '@budgie/cloud-sync/SyncRestoreReconciliationService',
    {
        make: Effect.gen(function* () {
            const recordRepository = yield* SyncRecordRepository;
            const pendingRepository = yield* SyncPendingRepository;
            const outboxRepository = yield* SyncOutboxRepository;
            const resetRepository = yield* SyncResetRepository;
            const applyService = yield* SyncApplyService;
            const shareRepository = yield* HouseholdShareRepository;
            const zoneMoveService = yield* HouseholdZoneMoveService;
            const accountRecordType: string = SyncRecordTypeEnum.ACCOUNT;
            const transactionRecordType: string = SyncRecordTypeEnum.TRANSACTION;
            const dataRecordTypes = new Set<string>(Object.values(SYNC_RECORD_DEFINITIONS).map(({ recordType }) => recordType));
            const deletionChunkSize = 500;

            const moveToPersonal = Effect.fnUntraced(function* (
                accounts: Effect.Success<typeof shareRepository.findUnconfirmedAccountShares>,
                isClearingPendingWork: boolean
            ) {
                if (isNotEmptyArray(accounts)) {
                    const moved = yield* zoneMoveService.moveAccounts(accounts, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE);

                    yield* zoneMoveService.alignMovedAccounts(moved, true);

                    if (!isClearingPendingWork) {
                        yield* shareRepository.removeRecoveredDeletes(moved.accountIds);
                    }
                }
            });

            const applyDeletions = Effect.fnUntraced(function* (deletions: readonly SyncIncomingDeletionInterface[]) {
                const results: SyncApplyResultInterface[] = [];

                for (let start = 0; start < deletions.length; start += deletionChunkSize) {
                    const result = yield* applyService.apply({ records: [], deletions: deletions.slice(start, start + deletionChunkSize) });

                    results.push(result);
                    yield* YIELD_TO_UI;
                }

                return results;
            });

            const restorePrivateAccounts = Effect.fnUntraced(function* () {
                const accounts = yield* shareRepository.findUnconfirmedAccountShares;
                const budgets = yield* shareRepository.findUnconfirmedBudgetShares;

                yield* moveToPersonal(accounts, true);
                yield* shareRepository.setShareEverything(false);

                for (const budget of budgets) {
                    yield* zoneMoveService.moveBudget(budget, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE);
                }

                yield* shareRepository.removeUnusedLabelCopies;
            });

            return {
                prepare: Effect.fn('SyncRestoreReconciliationService.prepare')(
                    function* (isClearingPendingWork: boolean, isEmptyZone: boolean = false) {
                        if (isClearingPendingWork) {
                            yield* restorePrivateAccounts();
                        }

                        if (isEmptyZone) {
                            return yield* resetRepository.clearSyncState();
                        }

                        if (isClearingPendingWork) {
                            yield* resetRepository.clearPendingWork(true);
                        }

                        yield* recordRepository.invalidateForRestore;
                    },
                    effect => Db.transaction(effect)
                ),
                complete: Effect.fn('SyncRestoreReconciliationService.complete')(function* <E = never>(
                    syncZone: string,
                    zoneInventory: ReadonlySet<string>,
                    readHousehold: Effect.Effect<ReadonlySet<string>, E> = Effect.succeed(new Set<string>())
                ) {
                    const missing = (yield* recordRepository.findUnconfirmed).filter(
                        record => record.syncZone === syncZone && !zoneInventory.has(record.syncId)
                    );

                    const moves = syncZone === PERSONAL_SYNC_ZONE ? yield* shareRepository.findPendingMoves : [];
                    const candidates = [...missing, ...moves];
                    const possibleMoves = [
                        ...moves,
                        ...missing.filter(({ recordType }) => recordType === transactionRecordType || recordType === accountRecordType)
                    ];
                    const household = syncZone === PERSONAL_SYNC_ZONE && isNotEmptyArray(possibleMoves) ? yield* readHousehold : null;
                    const destinations = new Set(possibleMoves.filter(({ syncId }) => household?.has(syncId)).map(({ syncId }) => syncId));

                    if (destinations.size > 0) {
                        for (const { syncId } of yield* shareRepository.findSeparateRecords([...destinations])) {
                            destinations.delete(syncId);
                        }
                    }

                    const accounts = candidates.filter(
                        record => record.recordType === accountRecordType && !destinations.has(record.syncId)
                    );
                    const retained =
                        syncZone === PERSONAL_SYNC_ZONE && isNotEmptyArray(accounts)
                            ? yield* shareRepository.findAccountsWithLocalPayments(accounts.map(({ syncId }) => syncId))
                            : [];
                    const retainedIds = new Set(retained.map(({ syncId }) => syncId));

                    if (isNotEmptyArray(retained)) {
                        yield* Db.transaction(
                            Effect.gen(function* () {
                                const pending = yield* pendingRepository.findPendingByKeys(retained);
                                const changedColumns = yield* stringifySyncJson([`${SYNC_MOVED_FROM_MARKER_PREFIX}${HOUSEHOLD_SYNC_ZONE}`]);

                                yield* recordRepository.markDeleted(missing.filter(record => retainedIds.has(record.syncId)));
                                yield* recordRepository.bulkUpsert(
                                    pending.map(move => ({ ...move, schemaVersion: SYNC_RECORD_SCHEMA_VERSION }))
                                );
                                yield* pendingRepository.removePendingBatch(retained);
                                for (const { syncId, recordType } of pending) {
                                    yield* outboxRepository.enqueue({
                                        recordType,
                                        syncZone,
                                        syncId,
                                        operation: SyncOutboxOperationEnum.SAVE,
                                        changedColumns
                                    });
                                }
                            })
                        );
                    }

                    const deletions: SyncIncomingDeletionInterface[] = [];
                    const payments: SyncIncomingDeletionInterface[] = [];
                    const recoverAccounts = syncZone === HOUSEHOLD_SYNC_ZONE && isNotEmptyArray(accounts);

                    for (const { syncId, recordType } of candidates) {
                        if (!destinations.has(syncId) && !retainedIds.has(syncId)) {
                            if (recoverAccounts && recordType === transactionRecordType) {
                                payments.push({ recordType, recordName: syncId, zone: syncZone });
                            } else if (dataRecordTypes.has(recordType)) {
                                deletions.push({ recordType, recordName: syncId, zone: syncZone });
                            } else {
                                yield* recordRepository.remove(syncZone, syncId);
                            }
                        }
                    }

                    const removedPayments = yield* applyDeletions(payments);

                    if (recoverAccounts) {
                        yield* shareRepository.findMissingSharedAccounts(accounts.map(({ syncId }) => syncId)).pipe(
                            Effect.flatMap(rows => moveToPersonal(rows, false)),
                            effect => Db.transaction(effect)
                        );
                    }

                    const results = yield* applyDeletions(deletions);

                    if (syncZone === HOUSEHOLD_SYNC_ZONE) {
                        yield* shareRepository.removeUnusedLabelCopies;
                    }

                    yield* outboxRepository.enqueueUnrecorded(syncZone);

                    return [...removedPayments, ...results];
                })
            };
        })
    }
) {
    static readonly layer = Layer.effect(SyncRestoreReconciliationService, SyncRestoreReconciliationService.make).pipe(
        Layer.provide([
            SyncRecordRepository.layer,
            SyncPendingRepository.layer,
            SyncOutboxRepository.layer,
            SyncResetRepository.layer,
            HouseholdShareRepository.layer,
            HouseholdZoneMoveService.layer
        ])
    );
}
