import type { SyncRecordTypeEnum } from '@budgie/contracts';

export interface HouseholdTransactionReferenceInterface {
    readonly recordType: SyncRecordTypeEnum;
    readonly syncZone: string;
    readonly syncId: string;
    readonly columnName: string;
}
