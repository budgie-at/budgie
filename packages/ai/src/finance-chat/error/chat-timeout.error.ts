import * as Schema from 'effect/Schema';

import { ChatTimeoutScopeEnum } from '../enum/chat-timeout-scope.enum';

export class ChatTimeoutError extends Schema.TaggedError<ChatTimeoutError, { readonly brand: unique symbol }>()('ChatTimeoutError', {
    scope: Schema.Enum(ChatTimeoutScopeEnum)
}) {}
