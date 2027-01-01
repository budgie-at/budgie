import * as Schema from 'effect/Schema';

export class SyncStatementEmptyError extends Schema.TaggedError<SyncStatementEmptyError, { readonly brand: unique symbol }>()(
    'SyncStatementEmptyError',
    {}
) {}
