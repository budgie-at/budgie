import { isString } from '@rnw-community/shared';

import { readSyncLines } from './read-sync-lines.util';

import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';

const LINE_FIELDS = ['entries', 'tags', 'categoryLimits', 'sinkingFunds'];

export const listSyncReferences = (fields: EncodedSyncFieldsType): readonly string[] => [
    ...Object.entries(fields).flatMap(([field, value]) => (field.endsWith('SyncId') && isString(value) ? [value] : [])),
    ...LINE_FIELDS.flatMap(field => readSyncLines(fields[field]).flatMap(listSyncReferences))
];
