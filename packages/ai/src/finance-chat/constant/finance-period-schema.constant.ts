import * as Schema from 'effect/Schema';

import { FinancePeriodEnum } from '../enum/finance-period.enum';

const isCalendarDate = (value: string): boolean => {
    const [year, month, day] = value.split('-').map(part => Number(part));
    const date = new Date(Date.UTC(year, month - 1, day));

    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

const IsoDateSchema = Schema.String.check(
    Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u),
    Schema.makeFilter(isCalendarDate, { expected: 'a calendar date in YYYY-MM-DD form' })
);

const DateRangeSchema = Schema.Struct({ from: IsoDateSchema, to: IsoDateSchema }).check(
    Schema.makeFilter(range => range.from <= range.to, { expected: 'a range that starts on or before its end' })
);

export const FinancePeriodSchema = Schema.Union([
    Schema.Literals([
        FinancePeriodEnum.THIS_WEEK,
        FinancePeriodEnum.LAST_WEEK,
        FinancePeriodEnum.THIS_MONTH,
        FinancePeriodEnum.LAST_MONTH,
        FinancePeriodEnum.THIS_QUARTER,
        FinancePeriodEnum.LAST_QUARTER,
        FinancePeriodEnum.THIS_YEAR,
        FinancePeriodEnum.LAST_YEAR
    ]),
    Schema.Struct({
        period: Schema.Literal(FinancePeriodEnum.LAST_N_DAYS),
        days: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 366 }))
    }),
    DateRangeSchema
]);

export type FinancePeriod = typeof FinancePeriodSchema.Type;
