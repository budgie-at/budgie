export interface YieldScrubComparisonInterface {
    readonly current: number;
    readonly previous: number;
    readonly previousStart: string | null;
    readonly isSeasonal: boolean;
}
