import * as Schema from 'effect/Schema';

export class TransferBatchOrderDependentError extends Schema.TaggedError<
    TransferBatchOrderDependentError,
    { readonly brand: unique symbol }
>()('TransferBatchOrderDependentError', {}) {}
