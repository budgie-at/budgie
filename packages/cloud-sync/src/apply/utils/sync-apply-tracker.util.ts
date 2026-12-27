import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { SYNC_WAKE_LIMIT } from '../constant/sync-wake-limit.constant';

import type { DecodedSyncRecordInterface } from '../../mapping/interface/decoded-sync-record.interface';
import type { SyncApplyResultInterface } from '../interface/sync-apply-result.interface';
import type { SyncDerivedMergeInterface } from '../interface/sync-derived-merge.interface';
import type { SyncOwnerTransferRetryInterface } from '../interface/sync-owner-transfer-retry.interface';
import type { SyncPausedZoneInterface } from '../interface/sync-paused-zone.interface';
import type { SyncReenqueuedRecordInterface } from '../interface/sync-reenqueued-record.interface';
import type { SyncRejectedRecordInterface } from '../interface/sync-rejected-record.interface';

export class SyncApplyTracker {
    wakeBudget = SYNC_WAKE_LIMIT;
    readonly ownerTransferRetries: SyncOwnerTransferRetryInterface[] = [];
    readonly leftRecords: Pick<DecodedSyncRecordInterface, 'recordType' | 'recordName' | 'zone'>[] = [];
    private readonly touchedByType = new Map<string, Set<string>>();
    private readonly touchedByTable = new Map<string, Set<string>>();
    private readonly deletedByType = new Map<string, Set<string>>();
    private readonly accountIdSet = new Set<number>();
    private readonly leftMergeIdSet = new Set<number>();
    private readonly transactionIdSet = new Set<number>();
    private readonly replayedSyncIds = new Set<string>();
    private readonly replayedAccountIds = new Set<number>();
    private readonly outboxDecisions = new Map<string, SyncReenqueuedRecordInterface>();
    private readonly rejectedRecords: SyncRejectedRecordInterface[] = [];
    private skippedCount = 0;

    constructor(readonly isFetching: boolean) {}

    get accountIds(): readonly number[] {
        return [...this.accountIdSet];
    }

    get leftMergeIds(): readonly number[] {
        return [...this.leftMergeIdSet];
    }

    get transactionIds(): readonly number[] {
        return [...this.transactionIdSet];
    }

    addTouched(recordType: string, syncId: string, touchedRows: ReadonlyArray<readonly [string, string]>): void {
        SyncApplyTracker.addTo(this.touchedByType, recordType, syncId);
        for (const [tableName, rowSyncId] of touchedRows) {
            SyncApplyTracker.addTo(this.touchedByTable, tableName, rowSyncId);
        }
    }

    addDeleted(recordType: string, syncId: string): void {
        SyncApplyTracker.addTo(this.deletedByType, recordType, syncId);
    }

    addAccountIds(accountIds: readonly number[]): void {
        accountIds.forEach(accountId => this.accountIdSet.add(accountId));
    }

    addLeftMergeIds(mergeIds: readonly number[]): void {
        mergeIds.forEach(mergeId => this.leftMergeIdSet.add(mergeId));
    }

    addTransactionIds(transactionIds: readonly number[]): void {
        transactionIds.forEach(transactionId => this.transactionIdSet.add(transactionId));
    }

    replay(syncIds: readonly string[], accountIds: readonly number[]): void {
        syncIds.forEach(syncId => this.replayedSyncIds.add(syncId));
        accountIds.forEach(accountId => this.replayedAccountIds.add(accountId));
    }

    decideOutbox(decision: SyncReenqueuedRecordInterface): void {
        this.outboxDecisions.set(`${decision.syncZone}|${decision.syncId}`, decision);
    }

    reject(rejection: SyncRejectedRecordInterface): void {
        this.rejectedRecords.push(rejection);
    }

    skip(): void {
        this.skippedCount += 1;
    }

    touchedSyncIds(recordType: string): readonly string[] {
        return [...(this.touchedByType.get(recordType) ?? [])];
    }

    toResult(
        heldBack: number,
        pausedZones: readonly SyncPausedZoneInterface[],
        merged: readonly SyncDerivedMergeInterface[]
    ): SyncApplyResultInterface {
        return {
            ownerTransferRetries: this.ownerTransferRetries,
            touched: SyncApplyTracker.toRecord(this.touchedByType),
            touchedRows: SyncApplyTracker.toRecord(this.touchedByTable),
            deleted: SyncApplyTracker.toRecord(this.deletedByType),
            accountIds: this.accountIds,
            replayedSyncIds: [...this.replayedSyncIds].sort(),
            replayedAccountIds: [...this.replayedAccountIds],
            heldBack,
            skipped: this.skippedCount,
            rejected: this.rejectedRecords,
            pausedZones,
            reenqueued: [...this.outboxDecisions.values()].filter(({ changedColumns }) => !isEmptyArray(changedColumns)),
            merged
        };
    }

    private static addTo(target: Map<string, Set<string>>, key: string, value: string): void {
        const existing = target.get(key);

        if (isDefined(existing)) {
            existing.add(value);
        } else {
            target.set(key, new Set([value]));
        }
    }

    private static toRecord(source: ReadonlyMap<string, ReadonlySet<string>>): Readonly<Record<string, readonly string[]>> {
        return Object.fromEntries([...source].map(([key, values]) => [key, [...values].sort()]));
    }
}
