import type { RunwayComputationInterface } from '../../runway/interface/runway-computation.interface';

export interface BalanceRunwayInterface {
    readonly computation: RunwayComputationInterface;
    readonly hasEnoughHistory: boolean;
}
