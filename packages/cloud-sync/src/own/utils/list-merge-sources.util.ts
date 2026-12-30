import { isNotEmptyString } from '@rnw-community/shared';

import { SYNC_UNIT } from '../constant/sync-unit.constant';

import type { SyncDocType } from '../type/sync-doc.type';

export const listMergeSources = (doc: SyncDocType | undefined): readonly string[] => {
    const sources = doc?.[SYNC_UNIT.CORE]?.[0]['of'];

    return isNotEmptyString(sources) ? sources.split(',') : [];
};
