import type { AccountDebtTypeEnum } from '../../account/enum/account-debt-type.enum';
import type { AccountTypeEnum } from '../../account/enum/account-type.enum';
import type { InstrumentEntityInterface } from '../../instrument/entity/instrument-entity.interface';
import type { BalanceDebtOutstandingInterface } from './balance-debt-outstanding.interface';

export interface BalanceAccountInterface {
    readonly id: number;
    readonly title: string;
    readonly type: AccountTypeEnum;
    readonly debtType: AccountDebtTypeEnum;
    readonly isActive: boolean;
    readonly includeInNetWorth: boolean;
    readonly isSharedByOther: boolean;
    readonly isValued: boolean;
    readonly instrument: Pick<InstrumentEntityInterface, 'id' | 'code' | 'symbol' | 'type'>;
    readonly balance: number;
    readonly convertedBalance: number;
    readonly debtOutstanding: BalanceDebtOutstandingInterface | null;
}
