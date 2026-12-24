import { expect, it } from '@effect/vitest';

import { findLastOffsetIndexAtOrBefore } from '../src/transaction/utils/find-last-offset-index-at-or-before.util';

it('returns 0 for empty offsets or thresholds before the first offset', () => {
    expect(findLastOffsetIndexAtOrBefore([], 100)).toBe(0);
    expect(findLastOffsetIndexAtOrBefore([100, 200, 300], 50)).toBe(0);
    expect(findLastOffsetIndexAtOrBefore([100, 200, 300], 100)).toBe(0);
});

it('finds the last offset index at or before the threshold', () => {
    expect(findLastOffsetIndexAtOrBefore([100, 200, 300], 199.5)).toBe(0);
    expect(findLastOffsetIndexAtOrBefore([100, 200, 300], 200)).toBe(1);
    expect(findLastOffsetIndexAtOrBefore([100, 200, 300], 250)).toBe(1);
    expect(findLastOffsetIndexAtOrBefore([100, 200, 300], 300)).toBe(2);
    expect(findLastOffsetIndexAtOrBefore([100, 200, 300], 999)).toBe(2);
});

it('returns the last matching index when duplicate offsets exist', () => {
    expect(findLastOffsetIndexAtOrBefore([100, 200, 200, 200, 300], 200)).toBe(3);
    expect(findLastOffsetIndexAtOrBefore([100, 100, 200], 100)).toBe(1);
});

it('handles a single offset element', () => {
    expect(findLastOffsetIndexAtOrBefore([40], 10)).toBe(0);
    expect(findLastOffsetIndexAtOrBefore([40], 40)).toBe(0);
    expect(findLastOffsetIndexAtOrBefore([40], 80)).toBe(0);
});
