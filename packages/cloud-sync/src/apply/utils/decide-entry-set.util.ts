import { SyncEntrySetDecisionEnum } from '../enum/sync-entry-set-decision.enum';

import type { SyncEntrySetInputInterface } from '../interface/sync-entry-set-input.interface';

export const decideEntrySet = ({
    isUnsent,
    isContentEqual,
    isUploaded,
    isCategoryOnlyLocal,
    isSameIds,
    hasBase
}: SyncEntrySetInputInterface): SyncEntrySetDecisionEnum => {
    if (isUnsent && isContentEqual) {
        return SyncEntrySetDecisionEnum.NOTHING;
    }

    if (!isUnsent || (!isUploaded && !isCategoryOnlyLocal)) {
        return SyncEntrySetDecisionEnum.SERVER;
    }

    return isSameIds && hasBase ? SyncEntrySetDecisionEnum.MERGE : SyncEntrySetDecisionEnum.LOCAL;
};
