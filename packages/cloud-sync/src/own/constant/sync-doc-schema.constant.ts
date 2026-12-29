import * as Schema from 'effect/Schema';

export const SYNC_UNIT_SCHEMA = Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite, Schema.Boolean]));
const SyncStampSchema = Schema.Tuple([Schema.Literals([0, 1]), Schema.Finite, Schema.String]);

export const SYNC_DOC_SCHEMA = Schema.Record(Schema.String, Schema.UndefinedOr(Schema.Tuple([SYNC_UNIT_SCHEMA, SyncStampSchema])));
export const SYNC_COPY_SCHEMA = Schema.Struct({ value: Schema.NullOr(SYNC_UNIT_SCHEMA), member: Schema.String });
