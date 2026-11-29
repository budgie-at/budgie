import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as TestClock from 'effect/testing/TestClock';

import { isDefined } from '@rnw-community/shared';

export const runWithClock = <A, E>(effect: Effect.Effect<A, E>) =>
    Effect.gen(function* () {
        const fiber = yield* effect.pipe(Effect.forkChild);

        yield* TestClock.withLive(Effect.sleep('5 millis')).pipe(
            Effect.andThen(TestClock.adjust('1 second')),
            Effect.repeat({ until: () => isDefined(fiber.pollUnsafe()) })
        );

        return yield* Fiber.await(fiber);
    });
