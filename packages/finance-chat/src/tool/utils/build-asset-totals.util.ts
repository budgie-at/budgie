import { AccountTypeEnum, CRYPTO_ACCOUNT_TYPES } from '@budgie/contracts';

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
) => {
    const ownAccounts = accounts.filter(account => account.includeInNetWorth && account.isValued && !account.isSharedByOther);

    return ASSET_GROUPS.map(({ key, types }) => ({
        key,
        value: context.formatAmount(
            ownAccounts.filter(account => types.includes(account.type)).reduce((total, account) => total + account.convertedBalance, 0)
        )
    }));
};
