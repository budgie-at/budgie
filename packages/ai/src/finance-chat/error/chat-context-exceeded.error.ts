import * as Schema from 'effect/Schema';

export class ChatContextExceededError extends Schema.TaggedError<ChatContextExceededError, { readonly brand: unique symbol }>()(
    'ChatContextExceededError',
    { contextTokens: Schema.Int }
) {}
