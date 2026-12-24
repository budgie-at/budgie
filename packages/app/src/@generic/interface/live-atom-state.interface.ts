import type * as AsyncResult from 'effect/reactivity/AsyncResult';

export interface LiveAtomStateInterface<A, E> {
    readonly result: AsyncResult.AsyncResult<A, E>;
    readonly isCurrentInitial: boolean;
}
