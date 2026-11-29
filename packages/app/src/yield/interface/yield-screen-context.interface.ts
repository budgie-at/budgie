import type { YieldChartModeEnum } from '../enum/yield-chart-mode.enum';
import type { YieldScreenKeyInterface } from './yield-screen-key.interface';

export interface YieldScreenContextInterface {
    readonly screenKey: YieldScreenKeyInterface;
    readonly mode: YieldChartModeEnum;
    readonly rangeCaption: string;
    readonly isPeriodCaption: boolean;
    readonly decimalPlaces: number;
    readonly symbol: string;
    readonly setMode: (mode: YieldChartModeEnum) => void;
}
