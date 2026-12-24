import type { MarketChartToneStyleInterface } from './market-chart-tone-style.interface';

export interface MarketChartSvgThemeInterface {
    readonly isFlat: boolean;
    readonly showFutureFill: boolean;
    readonly activeTone: MarketChartToneStyleInterface;
    readonly futureTone: MarketChartToneStyleInterface;
    readonly futureOpacity: number;
}
