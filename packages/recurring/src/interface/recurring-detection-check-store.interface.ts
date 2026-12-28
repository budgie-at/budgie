import type * as Effect from 'effect/Effect';

export interface RecurringDetectionCheckStoreInterface {
    readonly read: Effect.Effect<string | null>;
    readonly save: (check: string) => Effect.Effect<void>;
}
