import { SyncModeEnum, SyncStatusEnum } from '@budgie/contracts';

import { isPositiveNumber } from '@rnw-community/shared';

import type { SyncBatchResultInterface } from '../interface/sync-batch-result.interface';
import type { SyncEntityInterface, SyncUpdateEntityInterface } from '@budgie/contracts';

export const resolveSyncProgressUpdate = (
    sync: SyncEntityInterface,
    result: SyncBatchResultInterface,
    now: Date
): SyncUpdateEntityInterface => {
    const transactionCount = result.transactionCount ?? result.transactions.length;
    const baseUpdate = { transactionCount: sync.transactionCount + transactionCount, errorCount: 0, lastError: null, lastErrorCode: null };

    if (result.completed && sync.mode === SyncModeEnum.FORWARD) {
        return { ...baseUpdate, status: SyncStatusEnum.IDLE, forwardSyncedAt: now, forwardSyncFromAt: result.nextFrom };
    }

    if (result.completed) {
        return {
            ...baseUpdate,
            mode: SyncModeEnum.FORWARD,
            status: SyncStatusEnum.IDLE,
            backwardSyncedAt: result.nextTo,
            backwardSyncFromAt: result.nextFrom
        };
    }

    if (sync.mode === SyncModeEnum.BACKWARD) {
        const nextBackwardSyncedAt = isPositiveNumber(transactionCount) ? null : (sync.backwardSyncedAt ?? result.nextTo);

        return { ...baseUpdate, backwardSyncedAt: nextBackwardSyncedAt, backwardSyncFromAt: result.nextTo, backwardBatchAt: now };
    }

    return { ...baseUpdate, forwardSyncFromAt: result.nextFrom };
};
