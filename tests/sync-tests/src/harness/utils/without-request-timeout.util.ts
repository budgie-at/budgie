import * as Clock from 'effect/Clock';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';

const REQUEST_TIMEOUT_MS = 30_000;

export const withoutRequestTimeout = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.clockWith(clock =>
        effect.pipe(
            Effect.provideService(
                Clock.Clock,
                Object.assign(Object.create(clock), {
                    sleep: (duration: Duration.Duration) =>
                        Duration.toMillis(duration) === REQUEST_TIMEOUT_MS ? Effect.never : clock.sleep(duration)
                })
            )
        )
    );
