import * as Schema from 'effect/Schema';

export class ChatGuardrailError extends Schema.TaggedError<ChatGuardrailError, { readonly brand: unique symbol }>()(
    'ChatGuardrailError',
    {}
) {}
