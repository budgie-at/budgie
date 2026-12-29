import { SyncRecordTypeEnum } from '@budgie/contracts';

import { SYNC_UNIT } from './sync-unit.constant';

export const SYNC_UNIT_BY_FIELD: Readonly<Record<string, Readonly<Record<string, string | undefined>>>> = {
    [SyncRecordTypeEnum.ACCOUNT]: {
        updatedAt: '',
        deletedAt: SYNC_UNIT.GONE,
        instrumentCodeDefinition: 'instrumentCode',
        targetBalance: 'instrumentCode',
        targetBaseInstrumentCode: 'instrumentCode',
        targetBaseInstrumentCodeDefinition: 'instrumentCode',
        targetBaseExchangeRate: 'instrumentCode',
        targetBaseAmount: 'instrumentCode'
    },
    [SyncRecordTypeEnum.TRANSACTION]: {
        updatedAt: '',
        linkId: '',
        legCount: '',
        consolidationType: '',
        deletedAt: SYNC_UNIT.GONE,
        consolidationParentTransactionSyncId: SYNC_UNIT.INTO,
        type: SYNC_UNIT.CORE,
        operatedAt: SYNC_UNIT.CORE,
        fromAccountSyncId: SYNC_UNIT.CORE,
        toAccountSyncId: SYNC_UNIT.CORE,
        exchangeRate: SYNC_UNIT.CORE,
        fundAccountSyncId: SYNC_UNIT.CORE,
        yieldKind: SYNC_UNIT.CORE,
        yieldSourceAccountSyncId: SYNC_UNIT.CORE,
        entries: SYNC_UNIT.CORE
    }
};
