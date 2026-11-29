import { expect, it } from '@effect/vitest';

import { buildYieldAxis } from '../src/yield/utils/build-yield-axis.util';

it.each([
    [612, 0, { top: 750, bottom: 0 }],
    [118, 0, { top: 150, bottom: 0 }],
    [0.58, 0, { top: 0.75, bottom: 0 }],
    [1.19, 0, { top: 2, bottom: 0 }],
    [50, 0, { top: 60, bottom: 0 }],
    [100, -12, { top: 120, bottom: -12 }],
    [0, 0, { top: 1, bottom: 0 }]
])(
    'tops (%d, %d) at the smallest labelable nice value with headroom above the peak, the floor at the deepest tax',
    (max, min, expected) => {
        expect(buildYieldAxis(max, min)).toEqual(expected);
    }
);

it('survives tiny and huge values', () => {
    expect(buildYieldAxis(0.0003, 0).top).toBe(0.01);
    expect(buildYieldAxis(0.0105, 0).top).toBe(0.02);
    expect(buildYieldAxis(1e12, 0)).toEqual({ top: 1.2e12, bottom: 0 });
});

it('scales to the tax when nothing was earned', () => {
    expect(buildYieldAxis(0, -50)).toEqual({ top: 60, bottom: -50 });
});

it.each([
    [Number.NaN, 0],
    [10, Number.NaN],
    [Number.POSITIVE_INFINITY, 0],
    [0, Number.NEGATIVE_INFINITY],
    [Number.NaN, -50]
])('falls back to the empty axis for (%d, %d)', (max, min) => {
    expect(buildYieldAxis(max, min)).toEqual({ top: 1, bottom: 0 });
});
