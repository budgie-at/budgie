import type { InstrumentMarketEventEntityInterface } from '@budgie/contracts';

export type SplitType = Pick<InstrumentMarketEventEntityInterface, 'eventDate' | 'value'>;
