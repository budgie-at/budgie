import { AiModelUnavailableReasonEnum } from '@budgie/contracts';
import * as Schema from 'effect/Schema';

export class ChatModelUnavailableError extends Schema.TaggedError<ChatModelUnavailableError, { readonly brand: unique symbol }>()(
    'ChatModelUnavailableError',
    { reason: Schema.Enum(AiModelUnavailableReasonEnum) }
) {}
