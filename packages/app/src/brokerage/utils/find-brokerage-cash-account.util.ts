import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { isBrokerageCashAccount } from './is-brokerage-cash-account.util';

import type { AccountWithInstrumentEntityInterface } from '@budgie/contracts';

export const findBrokerageCashAccount = (
    accounts: readonly AccountWithInstrumentEntityInterface[],
    quoteInstrumentId: number | null
): AccountWithInstrumentEntityInterface | undefined => {
    const cashAccounts = accounts.filter(isBrokerageCashAccount);
    const activeAccounts = cashAccounts.filter(account => !isDefined(account.deletedAt));
    const candidates = isNotEmptyArray(activeAccounts) ? activeAccounts : cashAccounts;

    return candidates.find(account => account.instrumentId === quoteInstrumentId) ?? candidates.at(0);
};
