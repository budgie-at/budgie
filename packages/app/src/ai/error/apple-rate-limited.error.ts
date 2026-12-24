import * as Schema from 'effect/Schema';

export class AppleRateLimitedError extends Schema.TaggedError<AppleRateLimitedError, { readonly brand: unique symbol }>()(
    'AppleRateLimitedError',
    {}
) {}
