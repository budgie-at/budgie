import * as Schema from 'effect/Schema';

import { ChatGuardrailReasonEnum } from '../enum/chat-guardrail-reason.enum';

export class ChatGuardrailError extends Schema.TaggedError<ChatGuardrailError, { readonly brand: unique symbol }>()('ChatGuardrailError', {
    reason: Schema.Enum(ChatGuardrailReasonEnum)
}) {}
