import type { Db, DbError } from '@budgie/contracts';
import type * as Effect from 'effect/Effect';

export type PriceLookupType = (day: string) => Effect.Effect<number | null, DbError, Db>;
