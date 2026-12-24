import * as Schema from 'effect/Schema';

const optionalNullable = <S extends Schema.Top>(schema: S) => schema.pipe(Schema.NullOr, Schema.optional);

const MonobankStatementItemApiSchema = Schema.Struct({
    id: Schema.String,
    time: Schema.Finite,
    amount: Schema.Finite,
    balance: Schema.Finite,
    currencyCode: Schema.Finite,
    description: optionalNullable(Schema.String),
    mcc: optionalNullable(Schema.Finite),
    originalMcc: optionalNullable(Schema.Finite),
    operationAmount: optionalNullable(Schema.Finite),
    commissionRate: optionalNullable(Schema.Finite),
    cashbackAmount: optionalNullable(Schema.Finite),
    hold: optionalNullable(Schema.Boolean),
    receiptId: optionalNullable(Schema.String),
    invoiceId: optionalNullable(Schema.String),
    counterEdrpou: optionalNullable(Schema.String),
    counterIban: optionalNullable(Schema.String),
    counterName: optionalNullable(Schema.String),
    comment: optionalNullable(Schema.String)
});

export const MonobankStatementListApiSchema = Schema.Array(MonobankStatementItemApiSchema);

export type MonobankStatementItemApiInterface = typeof MonobankStatementItemApiSchema.Type;
