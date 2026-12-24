import { expect, it } from '@effect/vitest';

import { resolveDisplayDecimalPlaces } from '../src/i18n/utils/resolve-display-decimal-places.util';

it('keeps cents for a non-zero amount below one unit when cents are hidden', () => {
    expect([0.4, -0.04, 0.99, 0.005].map(amount => resolveDisplayDecimalPlaces(amount, 0))).toEqual([2, 2, 2, 2]);
});

it('keeps the setting for zero, whole-unit amounts and visible cents', () => {
    expect([
        resolveDisplayDecimalPlaces(0, 0),
        resolveDisplayDecimalPlaces(0.004, 0),
        resolveDisplayDecimalPlaces(0.996, 0),
        resolveDisplayDecimalPlaces(1, 0),
        resolveDisplayDecimalPlaces(-12.6, 0),
        resolveDisplayDecimalPlaces(0.4, 2)
    ]).toEqual([0, 0, 0, 0, 0, 2]);
});
