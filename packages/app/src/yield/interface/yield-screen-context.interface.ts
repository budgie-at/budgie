import type { YieldChartModeEnum } from '../enum/yield-chart-mode.enum';
import type { YieldScreenKeyInterface } from './yield-screen-key.interface';
import type { YieldQueryKeyInterface } from '@budgie/market';

export interface YieldScreenContextInterface {
    readonly screenKey: YieldScreenKeyInterface;
    readonly requestedKey: YieldQueryKeyInterface;
    readonly mode: YieldChartModeEnum;
    readonly rangeCaption: string;
    readonly decimalPlaces: number;
    readonly symbol: string;
    readonly setMode: (mode: YieldChartModeEnum) => void;
}
