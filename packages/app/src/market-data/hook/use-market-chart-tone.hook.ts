import { useUniwind } from 'uniwind';

import { isDefined, isNumber, isPositiveNumber } from '@rnw-community/shared';

import { MarketChartToneEnum } from '../enum/market-chart-tone.enum';
import { getMarketChartTone } from '../utils/get-market-chart-tone.util';

import type { MarketChartPointInterface } from '../interface/market-chart-point.interface';
import type { MarketChartToneStyleInterface } from '../interface/market-chart-tone-style.interface';

const TONE_STYLES: Record<MarketChartToneEnum, MarketChartToneStyleInterface> = {
    [MarketChartToneEnum.POSITIVE]: {
        colorVariable: '--color-positive-foreground',
        strokeClassName: 'accent-positive-foreground',
        dotClassName: 'bg-positive-foreground'
    },
    [MarketChartToneEnum.NEGATIVE]: {
        colorVariable: '--color-destructive-foreground',
        strokeClassName: 'accent-destructive-foreground',
        dotClassName: 'bg-destructive-foreground'
    },
    [MarketChartToneEnum.NEUTRAL]: {
        colorVariable: '--color-secondary-foreground',
        strokeClassName: 'accent-secondary-foreground',
        dotClassName: 'bg-secondary-foreground'
    }
};
const EMPTY_VALUES: readonly number[] = [];
const LIGHT_FUTURE_OPACITY = 0.7;
const DARK_FUTURE_OPACITY = 0.55;

export const useMarketChartTone = (prices: readonly MarketChartPointInterface[], selectedIndex: number | null, isNeutral: boolean) => {
    const firstPrice = prices.at(0)?.price;
    const lastPrice = prices.at(-1)?.price;
    const activeEndPrice = isNumber(selectedIndex) ? (prices.at(selectedIndex)?.price ?? lastPrice) : lastPrice;
    const rangeValues = isDefined(firstPrice) && isDefined(lastPrice) ? [firstPrice, lastPrice] : EMPTY_VALUES;
    const activeValues = isDefined(firstPrice) && isDefined(activeEndPrice) ? [firstPrice, activeEndPrice] : EMPTY_VALUES;
    const rangeTone = isNeutral ? MarketChartToneEnum.NEUTRAL : getMarketChartTone(rangeValues);
    const activeTone = TONE_STYLES[isNeutral ? MarketChartToneEnum.NEUTRAL : getMarketChartTone(activeValues)];
    const futureTone = TONE_STYLES[isPositiveNumber(selectedIndex) ? MarketChartToneEnum.NEUTRAL : rangeTone];
    const { theme } = useUniwind();
    const dimmedOpacity = theme === 'dark' ? DARK_FUTURE_OPACITY : LIGHT_FUTURE_OPACITY;

    return {
        activeTone,
        futureTone,
        isRangeNeutral: rangeTone === MarketChartToneEnum.NEUTRAL,
        futureOpacity: selectedIndex === 0 ? 1 : dimmedOpacity
    };
};
