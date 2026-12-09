import type { WealthSeriesPointInterface } from './wealth-series-point.interface';

export interface NetWorthPointInterface extends Pick<WealthSeriesPointInterface, 'day' | 'value' | 'isEstimated'> {
    readonly assets: number;
    readonly liabilities: number;
}
