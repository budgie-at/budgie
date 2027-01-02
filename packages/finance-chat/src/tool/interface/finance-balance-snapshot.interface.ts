import type { FinanceToolContextInterface } from './finance-tool-context.interface';
import type { BalanceAccountInterface } from '@budgie/contracts';

export interface FinanceBalanceSnapshotInterface extends Pick<FinanceToolContextInterface, 'now' | 'language' | 'currencyCode'> {
    readonly accounts: readonly Pick<
        BalanceAccountInterface,
        'type' | 'convertedBalance' | 'isActive' | 'isSharedByOther' | 'includeInNetWorth'
    >[];
    readonly netWorth: number;
}
