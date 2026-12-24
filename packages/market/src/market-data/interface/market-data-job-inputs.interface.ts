import type { InstrumentMarketDataJobCreateEntityInterface } from '@budgie/contracts';

export interface MarketDataJobInputsInterface {
    readonly inputs: InstrumentMarketDataJobCreateEntityInterface[];
    readonly refetches: InstrumentMarketDataJobCreateEntityInterface[];
}
