import type { BalanceRunwayComputationInterface } from './balance-runway-computation.interface';

export interface BalanceRunwayInterface {
    readonly computation: BalanceRunwayComputationInterface;
    readonly hasEnoughHistory: boolean;
}
