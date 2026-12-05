import * as Schema from 'effect/Schema';

const optionalNullable = <S extends Schema.Top>(schema: S) => schema.pipe(Schema.NullOr, Schema.optional);

export const MonobankAccountApiSchema = Schema.Struct({
    id: Schema.String,
    currencyCode: Schema.Finite,
    balance: Schema.Finite,
    creditLimit: optionalNullable(Schema.Finite),
    type: optionalNullable(Schema.String),
    cashbackType: optionalNullable(Schema.String),
    iban: optionalNullable(Schema.String),
    maskedPan: Schema.String.pipe(Schema.Array, Schema.NullOr, Schema.optional)
});

export const MonobankJarApiSchema = Schema.Struct({
    id: Schema.String,
    currencyCode: Schema.Finite,
    balance: Schema.Finite,
    title: optionalNullable(Schema.String)
});

export const MonobankClientInfoApiSchema = Schema.Struct({
    name: optionalNullable(Schema.String),
    accounts: Schema.Unknown.pipe(Schema.Array, Schema.NullOr, Schema.optional),
    jars: Schema.Unknown.pipe(Schema.Array, Schema.NullOr, Schema.optional)
});

export type MonobankAccountApiInterface = typeof MonobankAccountApiSchema.Type;
export type MonobankJarApiInterface = typeof MonobankJarApiSchema.Type;
