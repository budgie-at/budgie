export interface MarketChartGeometryInterface {
    readonly xs: readonly number[];
    readonly ys: readonly number[];
    readonly linePath: string;
    readonly estimatedLinePath: string;
    readonly areaPath: string;
    readonly baselineY: number;
    readonly zeroY: number | null;
    readonly zeroStop: number | null;
    readonly firstX: number;
    readonly lastX: number;
    readonly isFlat: boolean;
}
