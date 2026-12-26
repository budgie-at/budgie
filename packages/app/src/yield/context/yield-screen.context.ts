import { YieldRangeEnum } from '@budgie/market';
import { createContext } from 'react';

import { emptyFn } from '@rnw-community/shared';

import { YieldChartModeEnum } from '../enum/yield-chart-mode.enum';

import type { YieldScreenContextInterface } from '../interface/yield-screen-context.interface';

const DEFAULT_KEY = {
    range: YieldRangeEnum.YEAR,
    positionAccountId: null,
    instrumentId: null,
    group: null,
    baseInstrumentId: 0
};

export const YieldScreenContext = createContext<YieldScreenContextInterface>({
    screenKey: {
        key: DEFAULT_KEY,
        focusDay: null,
        from: null,
        scopeId: null,
        period: null
    },
    requestedKey: DEFAULT_KEY,
    mode: YieldChartModeEnum.BARS,
    rangeCaption: '',
    decimalPlaces: 0,
    symbol: '',
    setMode: emptyFn
});
