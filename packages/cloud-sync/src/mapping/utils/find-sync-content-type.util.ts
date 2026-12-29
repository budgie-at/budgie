import { SyncRecordTypeEnum } from '@budgie/contracts';

const TRANSACTION_TYPES = new Set<string>([SyncRecordTypeEnum.TRANSACTION, SyncRecordTypeEnum.TRANSACTION_LEG]);

export const findSyncContentType = (recordType: string, recordName: string, encryptedFields: Readonly<Record<string, unknown>>): string => {
    if (!TRANSACTION_TYPES.has(recordType)) {
        return recordType;
    }

    return encryptedFields['linkId'] === recordName ? SyncRecordTypeEnum.TRANSACTION_LEG : SyncRecordTypeEnum.TRANSACTION;
};
