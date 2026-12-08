import { useCSSVariable } from 'uniwind';

import { isNumber } from '@rnw-community/shared';

import { MarketChartToneEnum } from '../enum/market-chart-tone.enum';
import { getMarketChartTone } from '../utils/get-market-chart-tone.util';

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
        dotClassName: 'bg-primary'
    }
} as const;

export const useMarketChartTone = (values: readonly number[], selectedIndex: number | null, isNeutral: boolean) => {
    const activeValues = isNumber(selectedIndex) ? values.slice(0, selectedIndex + 1) : values;
    const activeTone = TONE_STYLES[isNeutral ? MarketChartToneEnum.NEUTRAL : getMarketChartTone(activeValues)];
    const rangeTone = TONE_STYLES[isNeutral ? MarketChartToneEnum.NEUTRAL : getMarketChartTone(values)];

    return { activeTone, rangeStrokeClassName: rangeTone.strokeClassName, lineColor: useCSSVariable(activeTone.colorVariable) };
};
