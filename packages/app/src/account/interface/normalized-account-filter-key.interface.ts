import type { AccountDebtTypeEnum, AccountTypeEnum } from '@budgie/contracts';

export interface NormalizedAccountFilterKeyInterface {
    readonly debtType: AccountDebtTypeEnum | null;
    readonly excludeAccountId: number | null;
    readonly excludeTypes: readonly AccountTypeEnum[] | null;
    readonly includeTypes: readonly AccountTypeEnum[] | null;
    readonly onlyActive: boolean;
}
