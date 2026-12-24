import { ExternalSourceEnum } from '@budgie/contracts';
import * as Schema from 'effect/Schema';

export class SyncAccountUnavailableError extends Schema.TaggedError<SyncAccountUnavailableError, { readonly brand: unique symbol }>()(
    'SyncAccountUnavailableError',
    {
        provider: Schema.Enum(ExternalSourceEnum),
        accountId: Schema.String,
        message: Schema.String
    }
) {}
