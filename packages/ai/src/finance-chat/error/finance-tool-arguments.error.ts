import * as Schema from 'effect/Schema';

import { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';

export class FinanceToolArgumentsError extends Schema.TaggedError<FinanceToolArgumentsError, { readonly brand: unique symbol }>()(
    'FinanceToolArgumentsError',
    { tool: Schema.NullOr(Schema.Enum(FinanceChatToolEnum)) }
) {}
