import { isString } from '@rnw-community/shared';

import { SYNC_LINE_FIELDS } from '../constant/sync-line-fields.constant';

import { readSyncLines } from './read-sync-lines.util';

import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';

export const listSyncReferences = (fields: EncodedSyncFieldsType): readonly string[] => [
    ...Object.entries(fields).flatMap(([field, value]) => (field.endsWith('SyncId') && isString(value) ? [value] : [])),
    ...SYNC_LINE_FIELDS.flatMap(field => readSyncLines(fields[field]).flatMap(listSyncReferences))
];
