import { AccountDebtTypeEnum, AccountNatureEnum, AccountTypeEnum, HOUSEHOLD_SYNC_ZONE, UserIconNameEnum } from '@budgie/contracts';

import { DEFAULT_INSTRUMENT } from '../../src/settings/constants/default-instrument.constant';

import type { AccountWithInstrumentEntityInterface } from '@budgie/contracts';

export const buildAccount = (overrides: Partial<AccountWithInstrumentEntityInterface> = {}): AccountWithInstrumentEntityInterface => ({
    id: 1,
    title: 'Card',
    titleSearch: 'card',
    icon: UserIconNameEnum.CreditCard,
    parentId: null,
    iban: null,
    type: AccountTypeEnum.BANK,
    nature: AccountNatureEnum.ASSET,
    debtType: AccountDebtTypeEnum.LENT,
    instrumentId: 1,
    instrument: DEFAULT_INSTRUMENT,
    externalId: null,
    externalSource: null,
    integrationId: null,
    contactId: null,
    deadline: null,
    targetBaseInstrumentId: null,
    targetBaseExchangeRate: null,
    targetBaseAmount: null,
    interestRate: null,
    installmentCount: null,
    isActive: true,
    isExternal: false,
    includeInNetWorth: true,
    targetBalance: 0,
    order: 0,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    deletedAt: null,
    syncId: 'account-1',
    syncZone: HOUSEHOLD_SYNC_ZONE,
    ...overrides
});
