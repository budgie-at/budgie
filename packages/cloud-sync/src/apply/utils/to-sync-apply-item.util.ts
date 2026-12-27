import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { SYNC_MOVED_FROM_FIELD, SYNC_MOVED_TO_FIELD } from '../../mapping/constant/sync-moved-fields.constant';
import { decodeSyncRecord } from '../../mapping/utils/decode-sync-record.util';

import { omitStaleMovedTo } from './omit-stale-moved-to.util';
import { readMovedField } from './read-moved-field.util';
import { stringifySyncJson } from './stringify-sync-json.util';

import type { SyncApplyItemInterface } from '../interface/sync-apply-item.interface';

export const toSyncApplyItem = Effect.fnUntraced(function* (sent: unknown, systemFields: string | null, existingEnvelopeJson?: string) {
    const raw = omitStaleMovedTo(sent);
    const decoded = yield* decodeSyncRecord(raw);
    const envelopeJson = isDefined(existingEnvelopeJson) && raw === sent ? existingEnvelopeJson : yield* stringifySyncJson(raw);

    return {
        decoded,
        envelopeJson,
        systemFields,
        movedTo: readMovedField(raw, SYNC_MOVED_TO_FIELD),
        movedFrom: readMovedField(raw, SYNC_MOVED_FROM_FIELD)
    } satisfies SyncApplyItemInterface;
});
