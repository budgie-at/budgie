import type { DailyUnitsInterface } from '../../valuation/interface/daily-units.interface';
import type { YieldFactInterface } from './yield-fact.interface';

export interface YieldPositionInputInterface {
    readonly facts: readonly YieldFactInterface[];
    readonly movements: readonly DailyUnitsInterface[];
    readonly baseInstrumentId: number;
    readonly todayDay: string;
    readonly yieldWindowStart: string;
}
