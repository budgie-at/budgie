import { isNotEmptyString } from '@rnw-community/shared';

import { SYNC_UNIT } from '../constant/sync-unit.constant';

import type { SyncDocType } from '../type/sync-doc.type';

export const getMergeParent = (doc: SyncDocType | undefined): string | null => {
    const parent = doc?.[SYNC_UNIT.INTO]?.[0]['consolidationParentTransactionSyncId'];

    return isNotEmptyString(parent) ? parent : null;
};
