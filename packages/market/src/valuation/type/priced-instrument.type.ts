import type { InstrumentEntityInterface } from '@budgie/contracts';

export type PricedInstrumentType = Pick<InstrumentEntityInterface, 'id' | 'code' | 'type'>;
