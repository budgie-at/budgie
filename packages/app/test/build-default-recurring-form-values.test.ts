import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { buildDefaultRecurringFormValues } from '../src/recurring/utils/build-default-recurring-form-values.util';

const TODAY = new Date(2026, 5, 15);

it.effect.each([
    { name: 'today', firstPaymentDate: TODAY, endsOn: new Date(2027, 5, 15) },
    { name: 'an old payment', firstPaymentDate: new Date(2022, 0, 31), endsOn: new Date(2027, 5, 15) },
    { name: 'a later payment', firstPaymentDate: new Date(2026, 8, 1), endsOn: new Date(2027, 8, 1) }
])('ends a year after the later of today and the first payment: $name', ({ firstPaymentDate, endsOn }) =>
    Effect.sync(() => {
        expect(buildDefaultRecurringFormValues(1, TODAY, firstPaymentDate)).toMatchObject({ anchorDate: firstPaymentDate, endsOn });
    })
);
