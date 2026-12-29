import { SYNC_CLAIM_NAMES } from '../constant/sync-claim-names.constant';

import { readSyncLines } from './read-sync-lines.util';

import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';

export const listSyncClaims = (fields: EncodedSyncFieldsType): readonly string[] =>
    Object.entries(SYNC_CLAIM_NAMES).flatMap(([unit, name]) => readSyncLines(fields[unit]).map(line => `${line[name]}`));
