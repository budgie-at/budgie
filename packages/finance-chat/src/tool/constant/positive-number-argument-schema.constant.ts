import { convertFromMicroUnits } from '@budgie/contracts';
import * as Schema from 'effect/Schema';

export const PositiveNumberArgumentSchema = Schema.Finite.check(
    Schema.isBetween({ minimum: 0.01, maximum: convertFromMicroUnits(Number.MAX_SAFE_INTEGER) }),
    Schema.makeFilter(value => Number(value.toFixed(2)) === value, { expected: 'an amount with at most two decimal places' })
);
