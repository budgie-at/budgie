import { vi } from 'bun:test';

import { describe, expect, it } from '@effect/vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('react-native-reanimated', () => ({ useSharedValue: () => ({ get: () => 0, set: vi.fn() }) }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0 }) }));
vi.mock('@rnw-community/react-native-screen-chrome', () => ({ useScreenChrome: () => ({ config: { headerHeight: 44 } }) }));
vi.mock('../src/@generic/component/sticky-section-header-backdrop/sticky-section-header-backdrop', () => ({
    StickySectionHeaderBackdrop: () => null
}));

import { areStickyHeaderMetricsEqual } from '../src/@generic/hook/use-screen-chrome-sticky-list.hook';
import { areNumberArraysEqual } from '../src/@generic/utils/are-number-arrays-equal.util';

describe('areNumberArraysEqual', () => {
    it('matches identical numeric arrays and rejects length or element differences', () => {
        expect(areNumberArraysEqual([], [])).toBe(true);
        expect(areNumberArraysEqual([10, 20, 30], [10, 20, 30])).toBe(true);
        expect(areNumberArraysEqual([10, 20], [10, 20, 30])).toBe(false);
        expect(areNumberArraysEqual([10, 20], [10, 21])).toBe(false);
    });
});

describe('areStickyHeaderMetricsEqual', () => {
    it('matches identical metric arrays including infinite offsets', () => {
        const metrics = [
            { offset: 120, height: 32 },
            { offset: Number.POSITIVE_INFINITY, height: 0 }
        ];

        expect(
            areStickyHeaderMetricsEqual(
                metrics,
                metrics.map(item => ({ ...item }))
            )
        ).toBe(true);
    });

    it('detects length, offset, and height changes', () => {
        const base = [
            { offset: 120, height: 32 },
            { offset: 340, height: 32 }
        ];

        expect(areStickyHeaderMetricsEqual(base, [base[0]])).toBe(false);
        expect(areStickyHeaderMetricsEqual(base, [{ offset: 121, height: 32 }, base[1]])).toBe(false);
        expect(areStickyHeaderMetricsEqual(base, [{ offset: 120, height: 36 }, base[1]])).toBe(false);
    });
});
