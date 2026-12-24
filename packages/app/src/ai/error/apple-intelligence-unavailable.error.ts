import * as Schema from 'effect/Schema';

export class AppleIntelligenceUnavailableError extends Schema.TaggedError<
    AppleIntelligenceUnavailableError,
    { readonly brand: unique symbol }
>()('AppleIntelligenceUnavailableError', {}) {}
