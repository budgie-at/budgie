import { isDefined } from '@rnw-community/shared';

import type { SyncApplyResultInterface } from '../../apply/interface/sync-apply-result.interface';

const mergeRecordArrays = (
    left: Readonly<Record<string, readonly string[]>>,
    right: Readonly<Record<string, readonly string[]>>
): Readonly<Record<string, readonly string[]>> => {
    const merged = new Map<string, Set<string>>();

    for (const source of [left, right]) {
        for (const [key, values] of Object.entries(source)) {
            const existing = merged.get(key) ?? new Set<string>();

            values.forEach(value => existing.add(value));
            merged.set(key, existing);
        }
    }

    return Object.fromEntries([...merged].map(([key, values]) => [key, [...values].sort()]));
};

export const mergeSyncApplyResults = (current: SyncApplyResultInterface, next: SyncApplyResultInterface): SyncApplyResultInterface => {
    const retriesByKey = new Map<string, SyncApplyResultInterface['ownerTransferRetries'][number]>();

    for (const retry of [...current.ownerTransferRetries, ...next.ownerTransferRetries]) {
        retriesByKey.set(`${retry.linkId}|${retry.zone}`, retry);
    }

    const reenqueuedByKey = new Map<
        string,
        { readonly recordType: string; readonly syncZone: string; readonly syncId: string; readonly changedColumns: Set<string> }
    >();

    for (const entry of [...current.reenqueued, ...next.reenqueued]) {
        const key = `${entry.syncZone}|${entry.syncId}`;
        const existing = reenqueuedByKey.get(key);

        if (isDefined(existing)) {
            entry.changedColumns.forEach(column => existing.changedColumns.add(column));
        } else {
            reenqueuedByKey.set(key, {
                recordType: entry.recordType,
                syncZone: entry.syncZone,
                syncId: entry.syncId,
                changedColumns: new Set(entry.changedColumns)
            });
        }
    }

    return {
        ownerTransferRetries: [...retriesByKey.values()],
        touched: mergeRecordArrays(current.touched, next.touched),
        touchedRows: mergeRecordArrays(current.touchedRows, next.touchedRows),
        deleted: mergeRecordArrays(current.deleted, next.deleted),
        accountIds: [...new Set([...current.accountIds, ...next.accountIds])],
        replayedSyncIds: [...new Set([...current.replayedSyncIds, ...next.replayedSyncIds])].sort(),
        replayedAccountIds: [...new Set([...current.replayedAccountIds, ...next.replayedAccountIds])],
        heldBack: next.heldBack,
        skipped: current.skipped + next.skipped,
        rejected: [...current.rejected, ...next.rejected],
        pausedZones: next.pausedZones,
        reenqueued: [...reenqueuedByKey.values()].map(entry => ({
            ...entry,
            changedColumns: [...entry.changedColumns].sort()
        })),
        merged: [...current.merged, ...next.merged]
    };
};
