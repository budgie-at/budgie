import type { BaseEntityKeyType } from '../../@generic/type/base-entity-key.type';
import type { PartialByKeysType } from '../../@generic/type/partial-by-keys.type';
import type { InstrumentDailyMarketPriceEntityInterface } from './instrument-daily-market-price-entity.interface';

export type InstrumentDailyMarketPriceCreateEntityInterface = PartialByKeysType<
    Omit<InstrumentDailyMarketPriceEntityInterface, BaseEntityKeyType>,
    'adjustedPrice'
>;
