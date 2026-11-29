import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Schedule from 'effect/Schedule';
import * as Schema from 'effect/Schema';

import { AppleRateLimitedError } from '../../finance-chat/error/apple-rate-limited.error';

const isRateLimited = Schema.is(AppleRateLimitedError);

export const retryAppleRateLimit = <Value, Failure, Requirements>(effect: Effect.Effect<Value, Failure, Requirements>) =>
    effect.pipe(
        Effect.retry({
            times: 2,
            schedule: Schedule.spaced(Duration.seconds(1)),
            while: error => isRateLimited(error)
        })
    );
