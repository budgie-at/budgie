import { isDefined } from '@rnw-community/shared';

import { SYNC_LOST_MERGE_ID } from '../constant/sync-lost-merge-id.constant';

import type { SyncMergeParentInputInterface } from '../interface/sync-merge-parent-input.interface';
import type { SyncCellType } from '../type/sync-cell.type';

const decideWinner = ({ base, local, server, isLocalChanged, isLocalUndone }: SyncMergeParentInputInterface): SyncCellType => {
    if (local.parent === server.parent || !isLocalChanged) {
        return server.parent;
    }

    const isServerUndone = !isDefined(server.parent) && (isDefined(base.parent) || (server.isMarked && !base.isMarked));

    if (server.parent === base.parent && !isServerUndone) {
        return local.parent;
    }

    if (isServerUndone || isLocalUndone) {
        return null;
    }

    return isDefined(local.parent) && local.isMarked && !server.isMarked ? local.parent : server.parent;
};

export const decideMergeParent = (input: SyncMergeParentInputInterface): SyncCellType => {
    const winner = decideWinner(input);

    return input.isDeleted || winner === SYNC_LOST_MERGE_ID ? null : winner;
};
