import type { SyncRowInterface } from '../../mapping/interface/sync-row.interface';
import type { Db, DbError } from '@budgie/contracts';
import type * as Effect from 'effect/Effect';

export interface SyncApplyQueueInterface {
    readonly isFetching: boolean;
    readonly isArriving: (name: string) => boolean;
    readonly heldFor: (names: readonly string[]) => readonly string[];
    readonly findWaitingMerge: (name: string) => Effect.Effect<readonly SyncRowInterface[] | null, DbError, Db>;
}
