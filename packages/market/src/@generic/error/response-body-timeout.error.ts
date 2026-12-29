import * as Schema from 'effect/Schema';

export class ResponseBodyTimeoutError extends Schema.TaggedError<ResponseBodyTimeoutError, { readonly brand: unique symbol }>()(
    'ResponseBodyTimeoutError',
    {}
) {}
