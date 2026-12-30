import { SyncRecordTypeEnum } from '@budgie/contracts';

export const SYNC_RECORD_ORDER = [
    SyncRecordTypeEnum.BANK_INTEGRATION,
    SyncRecordTypeEnum.CATEGORY,
    SyncRecordTypeEnum.TAG,
    SyncRecordTypeEnum.ACCOUNT,
    SyncRecordTypeEnum.RECURRING_SERIES,
    SyncRecordTypeEnum.BUDGET,
    SyncRecordTypeEnum.RULE,
    SyncRecordTypeEnum.TRANSACTION,
    SyncRecordTypeEnum.DEBT_EVENT
] as const;
