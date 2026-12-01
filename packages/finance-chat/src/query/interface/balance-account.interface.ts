import type { BalanceDebtOutstandingInterface } from './balance-debt-outstanding.interface';
import type { AccountTypeEnum, InstrumentEntityInterface } from '@budgie/contracts';

export interface BalanceAccountInterface {
    readonly id: number;
    readonly title: string;
    readonly type: AccountTypeEnum;
    readonly isActive: boolean;
    readonly includeInNetWorth: boolean;
    readonly isSharedByOther: boolean;
    readonly isValued: boolean;
    readonly instrument: Pick<InstrumentEntityInterface, 'id' | 'code' | 'symbol' | 'type'>;
    readonly balance: number;
    readonly convertedBalance: number;
    readonly debtOutstanding: BalanceDebtOutstandingInterface | null;
}
