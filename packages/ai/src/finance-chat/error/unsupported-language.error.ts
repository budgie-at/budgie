import * as Schema from 'effect/Schema';

export class UnsupportedLanguageError extends Schema.TaggedError<UnsupportedLanguageError, { readonly brand: unique symbol }>()(
    'UnsupportedLanguageError',
    { language: Schema.String }
) {}
