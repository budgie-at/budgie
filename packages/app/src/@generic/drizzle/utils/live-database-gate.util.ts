import * as Effect from 'effect/Effect';
import * as Latch from 'effect/Latch';
import * as Semaphore from 'effect/Semaphore';

const lock = Semaphore.makeUnsafe(1);
const isReplacing = Latch.makeUnsafe(false);

export const liveDatabaseGate = {
    replace: <A, E, R>(work: Effect.Effect<A, E, R>) =>
        Effect.acquireUseRelease(
            isReplacing.open,
            () => lock.withPermit(work),
            () => isReplacing.close
        ),
    check: <E, R>(open: Effect.Effect<unknown, E, R>) =>
        Effect.raceFirst(Effect.as(isReplacing.await, false), lock.withPermit(Effect.as(open, true)))
};
