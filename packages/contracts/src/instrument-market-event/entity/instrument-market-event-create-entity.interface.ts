import type { BaseEntityKeyType } from '../../@generic/type/base-entity-key.type';
import type { InstrumentMarketEventEntityInterface } from './instrument-market-event-entity.interface';

export type InstrumentMarketEventCreateEntityInterface = Omit<InstrumentMarketEventEntityInterface, BaseEntityKeyType>;
