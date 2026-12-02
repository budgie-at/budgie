import * as Schema from 'effect/Schema';

export class AiContentRejectedError extends Schema.TaggedError<AiContentRejectedError, { readonly brand: unique symbol }>()(
    'AiContentRejectedError',
    { isUnsupportedLocale: Schema.Boolean }
) {}
