export interface BalanceRunwayComputationInterface {
    readonly liquid: number;
    readonly burn: number;
    readonly income: number;
    readonly net: number;
    readonly runwayMonths: number | null;
    readonly runsOutAt: Date | null;
}
