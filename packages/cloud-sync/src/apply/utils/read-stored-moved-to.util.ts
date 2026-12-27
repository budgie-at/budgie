import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { isString } from '@rnw-community/shared';

import { SYNC_MOVED_TO_FIELD } from '../../mapping/constant/sync-moved-fields.constant';
import { SYNC_JSON_UNKNOWN_SCHEMA } from '../constant/sync-json-unknown-schema.constant';

import { omitStaleMovedTo } from './omit-stale-moved-to.util';
import { readMovedField } from './read-moved-field.util';

export const readStoredMovedTo = (payload: string | null): string | null => {
    if (!isString(payload) || !payload.includes(SYNC_MOVED_TO_FIELD)) {
        return null;
    }

    return readMovedField(omitStaleMovedTo(Option.getOrNull(Schema.decodeOption(SYNC_JSON_UNKNOWN_SCHEMA)(payload))), SYNC_MOVED_TO_FIELD);
};
