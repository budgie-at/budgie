import type { FinanceToolObservationInterface } from './finance-tool-observation.interface';
import type { Db, InstrumentEntityInterface } from '@budgie/contracts';
import type * as Effect from 'effect/Effect';

export interface FinanceChatHostConfigInterface {
    readonly defaultInstrument: Pick<InstrumentEntityInterface, 'id' | 'code' | 'symbol'>;
    readonly defaultDecimalPlaces: number;
    readonly observeTool?: (observation: FinanceToolObservationInterface) => Effect.Effect<void, never, Db>;
}
