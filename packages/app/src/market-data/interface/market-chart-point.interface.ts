import type { MarketChartReadoutInterface } from './market-chart-readout.interface';
import type { InstrumentDailyMarketPriceEntityInterface } from '@budgie/contracts';

export interface MarketChartPointInterface extends Pick<InstrumentDailyMarketPriceEntityInterface, 'price' | 'priceDate'> {
    readonly isEstimated?: boolean;
    readonly readout?: MarketChartReadoutInterface;
}
