import type { DeleteConfirmation } from '../component/deletable-row/deletable-row';
import type { AppServices } from '../runtime/app.runtime';
import type * as Cause from 'effect/Cause';
import type * as Effect from 'effect/Effect';

export interface SearchablePageListDeletionInterface<T> {
    readonly onDelete: (id: number) => Effect.Effect<unknown, Cause.YieldableError, AppServices>;
    readonly getConfirmation?: (item: T) => DeleteConfirmation | undefined;
}
