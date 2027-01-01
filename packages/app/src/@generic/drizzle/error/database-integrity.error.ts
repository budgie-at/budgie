import * as Schema from 'effect/Schema';

export class DatabaseIntegrityError extends Schema.TaggedError<DatabaseIntegrityError, { readonly brand: unique symbol }>()(
    'DatabaseIntegrityError',
    {}
) {}
