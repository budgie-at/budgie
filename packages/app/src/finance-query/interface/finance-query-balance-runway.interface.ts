import type { RunwayComputationInterface } from '../../runway/interface/runway-computation.interface';

export interface FinanceQueryBalanceRunwayInterface {
    readonly computation: RunwayComputationInterface;
    readonly isValued: boolean;
    readonly hasEnoughHistory: boolean;
}
