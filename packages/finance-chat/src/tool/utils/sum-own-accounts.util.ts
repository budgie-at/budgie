import type { AccountTypeEnum, BalanceAccountInterface } from '@budgie/contracts';

export const sumOwnAccounts = (accounts: readonly BalanceAccountInterface[], types: readonly AccountTypeEnum[]): number =>
    accounts
        .filter(account => types.includes(account.type) && !account.isSharedByOther && account.isActive && account.isValued)
        .reduce((sum, account) => sum + account.convertedBalance, 0);
