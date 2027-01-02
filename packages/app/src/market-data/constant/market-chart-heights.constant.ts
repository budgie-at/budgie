import { MarketChartValueKindEnum } from '../enum/market-chart-value-kind.enum';

export const MARKET_CHART_HEIGHTS: Record<MarketChartValueKindEnum, number> = {
    [MarketChartValueKindEnum.PRICE]: 184,
    [MarketChartValueKindEnum.NET_WORTH]: 296,
    [MarketChartValueKindEnum.SAVINGS]: 184
};
