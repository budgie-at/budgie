import type { EncodedSyncFieldsType } from '../../mapping/type/encoded-sync-fields.type';

export interface SyncRowRecordInterface {
    readonly syncId: string;
    readonly recordType: string;
    readonly fields: EncodedSyncFieldsType;
}
