import * as Schema from 'effect/Schema';

export class ChatTimeoutError extends Schema.TaggedError<ChatTimeoutError, { readonly brand: unique symbol }>()('ChatTimeoutError', {}) {}
