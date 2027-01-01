import { AccountTypeEnum, CRYPTO_ACCOUNT_TYPES, LIQUID_ACCOUNT_TYPES } from '@budgie/contracts';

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
) => [
    { key: 'account_scope', value: 'active owned accounts, regardless of net worth settings' },
    ...ASSET_GROUPS.flatMap(({ key, types }) => {
        const missingRate = accounts.some(
            account =>
                types.includes(account.type) && !account.isSharedByOther && account.isActive && account.balance !== 0 && !account.isValued
        );

        return missingRate ? [] : [{ key, value: context.formatAmount(sumOwnAccounts(accounts, types)) }];
    })
];
