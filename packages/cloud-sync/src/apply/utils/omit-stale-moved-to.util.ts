import { isDefined, isRecord } from '@rnw-community/shared';

import { SYNC_MOVED_TO_FIELD } from '../../mapping/constant/sync-moved-fields.constant';

export const omitStaleMovedTo = (raw: unknown): unknown => {
    const fields = isRecord(raw) ? raw['encryptedFields'] : null;

    if (!isRecord(raw) || !isRecord(fields) || !isDefined(fields[SYNC_MOVED_TO_FIELD]) || isDefined(fields['deletedAt'])) {
        return raw;
    }

    return { ...raw, encryptedFields: Object.fromEntries(Object.entries(fields).filter(([field]) => field !== SYNC_MOVED_TO_FIELD)) };
};
