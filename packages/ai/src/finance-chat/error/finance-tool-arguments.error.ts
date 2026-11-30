import * as Schema from 'effect/Schema';

export class FinanceToolArgumentsError extends Schema.TaggedError<FinanceToolArgumentsError, { readonly brand: unique symbol }>()(
    'FinanceToolArgumentsError',
    {}
) {}
