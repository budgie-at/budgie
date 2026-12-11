import * as Schema from 'effect/Schema';

const ChannelSchema = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 255 }));
const AlphaSchema = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }));

const RgbaColorSchema = Schema.Struct({ red: ChannelSchema, green: ChannelSchema, blue: ChannelSchema, alpha: AlphaSchema });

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
