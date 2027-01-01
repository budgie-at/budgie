import { AccountTypeEnum, CRYPTO_ACCOUNT_TYPES, LIQUID_ACCOUNT_TYPES } from '@budgie/contracts';

import { isPositiveNumber } from '@rnw-community/shared';

import { SAVINGS_ACCOUNT_TYPES } from '../constant/savings-account-types.constant';

import { sumOwnAccounts } from './sum-own-accounts.util';

import type { FinanceToolContextInterface } from '../interface/finance-tool-context.interface';
import type { BalanceAccountInterface } from '@budgie/contracts';

const ASSET_GROUPS = [
    { key: 'in_crypto', types: CRYPTO_ACCOUNT_TYPES },
    { key: 'in_stocks', types: [AccountTypeEnum.STOCKS] },
    { key: 'in_savings', types: SAVINGS_ACCOUNT_TYPES },
    { key: 'in_bank_and_cash', types: LIQUID_ACCOUNT_TYPES }
];

export const buildAssetTotals = (
    accounts: readonly BalanceAccountInterface[],
    context: Pick<FinanceToolContextInterface, 'formatAmount'>
) =>
    ASSET_GROUPS.map(({ key, types }) => {
        const leftOutCount = accounts.filter(
            account =>
                types.includes(account.type) &&
                !account.isSharedByOther &&
                account.balance !== 0 &&
                !(account.includeInNetWorth && account.isValued)
        ).length;
        const total = context.formatAmount(sumOwnAccounts(accounts, types));

        return { key, value: isPositiveNumber(leftOutCount) ? `${total}, not counting ${leftOutCount} more with a balance` : total };
    });
