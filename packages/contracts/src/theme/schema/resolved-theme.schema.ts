import * as Schema from 'effect/Schema';

const VariablesSchema = Schema.NullOr(Schema.Record(Schema.String, Schema.String));

export const ResolvedThemeJsonSchema = Schema.fromJsonString(
    Schema.Struct({
        uniwindTheme: Schema.Literals(['light', 'dark', 'system']),
        light: VariablesSchema,
        dark: VariablesSchema
    })
);
