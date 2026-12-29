import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';

export const omitSyncFields = (fields: EncodedSyncFieldsType, omitted: readonly string[]): EncodedSyncFieldsType =>
    Object.fromEntries(Object.entries(fields).filter(([field]) => !omitted.includes(field)));
