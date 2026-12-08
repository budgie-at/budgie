import { useCSSVariable } from 'uniwind';

import { isNumber, isPositiveNumber } from '@rnw-community/shared';

import { MarketChartToneEnum } from '../enum/market-chart-tone.enum';
import { getMarketChartTone } from '../utils/get-market-chart-tone.util';

import type { MarketChartPointInterface } from '../interface/market-chart-point.interface';

const TONE_STYLES = {
    [MarketChartToneEnum.POSITIVE]: {
        colorVariable: '--color-positive-strong',
        strokeClassName: 'accent-positive-strong',
        dotClassName: 'bg-positive-strong'
    },
    [MarketChartToneEnum.NEGATIVE]: {
        colorVariable: '--color-destructive-strong',
        strokeClassName: 'accent-destructive-strong',
        dotClassName: 'bg-destructive-strong'
    },
    [MarketChartToneEnum.NEUTRAL]: {
        colorVariable: '--color-secondary-foreground',
        strokeClassName: 'accent-secondary-foreground',
        dotClassName: 'bg-secondary-foreground'
    }
} as const;

export const useMarketChartTone = (prices: readonly MarketChartPointInterface[], selectedIndex: number | null, isNeutral: boolean) => {
    const values = prices.map(price => price.price);
    const activeValues = isNumber(selectedIndex) ? values.slice(0, selectedIndex + 1) : values;
    const rangeTone = isNeutral ? MarketChartToneEnum.NEUTRAL : getMarketChartTone(values);
    const activeTone = TONE_STYLES[isNeutral ? MarketChartToneEnum.NEUTRAL : getMarketChartTone(activeValues)];
    const futureTone = TONE_STYLES[isPositiveNumber(selectedIndex) ? MarketChartToneEnum.NEUTRAL : rangeTone];

    return {
        activeTone,
        futureTone,
        isRangeNeutral: rangeTone === MarketChartToneEnum.NEUTRAL,
        activeColor: useCSSVariable(activeTone.colorVariable),
        futureColor: useCSSVariable(futureTone.colorVariable)
    };
};
