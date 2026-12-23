import { AccountTypeEnum, CRYPTO_ACCOUNT_TYPES } from '@budgie/contracts';

import { isPositiveNumber } from '@rnw-community/shared';

import type { FinanceToolContextInterface } from '../interface/finance-tool-context.interface';
import type { BalanceAccountInterface } from '@budgie/contracts';

const ASSET_GROUPS = [
    { key: 'in_crypto', types: CRYPTO_ACCOUNT_TYPES },
    { key: 'in_stocks', types: [AccountTypeEnum.STOCKS] },
    { key: 'in_savings', types: [AccountTypeEnum.SAVINGS, AccountTypeEnum.DEPOSIT] },
    { key: 'in_bank_and_cash', types: [AccountTypeEnum.BANK, AccountTypeEnum.BANK_SYNC, AccountTypeEnum.CASH] }
];

export const buildAssetTotals = (
    accounts: readonly BalanceAccountInterface[],
    context: Pick<FinanceToolContextInterface, 'formatAmount'>
) =>
    ASSET_GROUPS.map(({ key, types }) => {
        const ownAccounts = accounts.filter(account => types.includes(account.type) && !account.isSharedByOther);
        const counted = ownAccounts.filter(account => account.includeInNetWorth && account.isValued);
        const leftOutCount = ownAccounts.filter(account => account.balance !== 0 && !counted.includes(account)).length;
        const total = context.formatAmount(counted.reduce((sum, account) => sum + account.convertedBalance, 0));

        return { key, value: isPositiveNumber(leftOutCount) ? `${total}, not counting ${leftOutCount} more with money` : total };
    });
