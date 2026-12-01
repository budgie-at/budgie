import type { InstrumentEntityInterface } from '@budgie/contracts';

export interface FinanceChatHostConfigInterface {
    readonly defaultInstrument: Pick<InstrumentEntityInterface, 'id' | 'code' | 'symbol'>;
    readonly defaultDecimalPlaces: number;
}
