import * as Schema from 'effect/Schema';

import { ChatModelUnavailableReasonEnum } from '../enum/chat-model-unavailable-reason.enum';

export class ChatModelUnavailableError extends Schema.TaggedError<ChatModelUnavailableError, { readonly brand: unique symbol }>()(
    'ChatModelUnavailableError',
    { reason: Schema.Enum(ChatModelUnavailableReasonEnum) }
) {}
