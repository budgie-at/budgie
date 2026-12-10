import * as Schema from 'effect/Schema';

const RgbaColorSchema = Schema.Struct({ red: Schema.Finite, green: Schema.Finite, blue: Schema.Finite, alpha: Schema.Finite });

export const ThemePaletteSchema = Schema.Struct({
    roles: Schema.optionalKey(Schema.Record(Schema.String, RgbaColorSchema)),
    overrides: Schema.optionalKey(Schema.Record(Schema.String, RgbaColorSchema)),
    scales: Schema.optionalKey(
        Schema.Struct({
            spacing: Schema.optionalKey(Schema.Finite),
            radius: Schema.optionalKey(Schema.Finite),
            text: Schema.optionalKey(Schema.Finite),
            overrides: Schema.optionalKey(Schema.Record(Schema.String, Schema.Finite))
        })
    )
});

export const ThemePaletteJsonSchema = Schema.fromJsonString(ThemePaletteSchema);
