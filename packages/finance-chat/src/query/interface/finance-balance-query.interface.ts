import type { BalanceAccountInterface } from './balance-account.interface';
import type { BalanceRunwayInterface } from './balance-runway.interface';
import type { Db, DbError } from '@budgie/contracts';
import type * as Effect from 'effect/Effect';

export interface FinanceBalanceQueryInterface {
    readonly accounts: (defaultInstrumentId: number) => Effect.Effect<readonly BalanceAccountInterface[], DbError, Db>;
    readonly netWorth: (defaultInstrumentId: number) => Effect.Effect<number, DbError, Db>;
    readonly runway: (defaultInstrumentId: number, isCryptoIncluded: boolean) => Effect.Effect<BalanceRunwayInterface, DbError, Db>;
}
