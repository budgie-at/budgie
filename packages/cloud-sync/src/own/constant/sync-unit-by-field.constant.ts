import { SyncRecordTypeEnum } from '@budgie/contracts';

import { SYNC_UNIT } from './sync-unit.constant';

const COMMON_UNITS = { updatedAt: '', deletedAt: SYNC_UNIT.GONE };

export const SYNC_UNIT_BY_FIELD: Readonly<Record<string, Readonly<Record<string, string | undefined>>>> = {
    [SyncRecordTypeEnum.ACCOUNT]: {
        ...COMMON_UNITS,
        instrumentCodeDefinition: 'instrumentCode',
        targetBalance: 'instrumentCode',
        targetBaseInstrumentCode: 'instrumentCode',
        targetBaseInstrumentCodeDefinition: 'instrumentCode',
        targetBaseExchangeRate: 'instrumentCode',
        targetBaseAmount: 'instrumentCode'
    },
    [SyncRecordTypeEnum.TRANSACTION]: {
        ...COMMON_UNITS,
        linkId: '',
        legCount: '',
        consolidationType: '',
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
    },
    [SyncRecordTypeEnum.BANK_INTEGRATION]: COMMON_UNITS,
    [SyncRecordTypeEnum.BUDGET]: {
        ...COMMON_UNITS,
        instrumentCodeDefinition: 'instrumentCode',
        otherLimitUserEditedAt: 'otherLimit'
    },
    [SyncRecordTypeEnum.CATEGORY]: COMMON_UNITS,
    [SyncRecordTypeEnum.DEBT_EVENT]: {
        ...COMMON_UNITS,
        debtAccountSyncId: SYNC_UNIT.CORE,
        transactionSyncId: SYNC_UNIT.CORE,
        transactionEntrySyncId: SYNC_UNIT.CORE,
        direction: SYNC_UNIT.CORE,
        source: SYNC_UNIT.CORE,
        operatedAt: SYNC_UNIT.CORE,
        amount: SYNC_UNIT.CORE,
        baseAmount: SYNC_UNIT.CORE,
        baseExchangeRate: SYNC_UNIT.CORE,
        baseInstrumentCode: SYNC_UNIT.CORE,
        baseInstrumentCodeDefinition: SYNC_UNIT.CORE
    },
    [SyncRecordTypeEnum.RECURRING_SERIES]: { ...COMMON_UNITS, instrumentCodeDefinition: 'instrumentCode' },
    [SyncRecordTypeEnum.RULE]: {
        ...COMMON_UNITS,
        conditionMatchType: SYNC_UNIT.CORE,
        conditions: SYNC_UNIT.CORE,
        actions: SYNC_UNIT.CORE
    },
    [SyncRecordTypeEnum.TAG]: COMMON_UNITS
};
