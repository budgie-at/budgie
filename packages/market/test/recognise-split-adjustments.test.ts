import { describe, expect, it } from '@effect/vitest';

import { expectSplitAdjustments } from '../src/wealth/utils/expect-split-adjustments.util';
import { recogniseSplitAdjustments } from '../src/wealth/utils/recognise-split-adjustments.util';

import type { SplitMovementInterface } from '../src/wealth/interface/split-movement.interface';

const movement = (entryId: number, day: string, units: number, isAdjustment: boolean): SplitMovementInterface => ({
    entryId,
    day,
    createdDay: day,
    units,
    isAdjustment,
    unitPrice: null,
    adjustedPrice: null
});

const TWO_SPLITS = [
    { eventDate: '2026-02-02', value: 4 },
    { eventDate: '2026-03-02', value: 10 }
];

describe('split adjustment recognition', () => {
    it('never takes a small or opposite-sign adjustment for a split of a fractional holding', () => {
        const splits = [{ eventDate: '2026-02-02', value: 2 }];
        const holding = movement(1, '2026-01-05', 0.5, false);

        expect(recogniseSplitAdjustments(splits, [holding, movement(2, '2026-02-03', 0.05, true)])).toStrictEqual([]);
        expect(recogniseSplitAdjustments(splits, [holding, movement(2, '2026-02-03', -0.1, true)])).toStrictEqual([]);
    });

    it('treats a fractional holding sold down to zero as empty, so a dust adjustment is never a split correction', () => {
        const splits = [{ eventDate: '2026-02-02', value: 2 }];
        const movements = [
            movement(1, '2026-01-05', 0.1, false),
            movement(2, '2026-01-06', 0.2, false),
            movement(3, '2026-01-07', -0.3, false),
            movement(4, '2026-02-03', 0.000_001, true)
        ];

        expect(recogniseSplitAdjustments(splits, movements)).toStrictEqual([]);
    });

    it('takes the adjustment closest to the expected correction when two are within tolerance', () => {
        const splits = [{ eventDate: '2026-02-02', value: 2 }];
        const movements = [
            movement(1, '2026-01-05', 10, false),
            movement(2, '2026-02-03', 9.95, true),
            movement(3, '2026-02-04', 10, true)
        ];

        expect(recogniseSplitAdjustments(splits, movements).map(adjustment => adjustment.entryId)).toStrictEqual([3]);
    });

    it('counts a correction already recognised for an earlier split in the units held at a later one', () => {
        const splits = [
            { eventDate: '2026-02-02', value: 4 },
            { eventDate: '2026-03-02', value: 10 }
        ];
        const movements = [movement(1, '2026-01-05', 1, false), movement(2, '2026-03-10', 3, true), movement(3, '2026-03-11', 36, true)];

        expect(recogniseSplitAdjustments(splits, movements)).toStrictEqual([
            {
                entryId: 2,
                day: '2026-03-10',
                splitDay: '2026-02-02',
                ratio: 4,
                units: 3,
                splits: [{ eventDate: '2026-02-02', value: 4, units: 3, postSplitBasisEntries: [] }]
            },
            {
                entryId: 3,
                day: '2026-03-11',
                splitDay: '2026-03-02',
                ratio: 10,
                units: 36,
                splits: [{ eventDate: '2026-03-02', value: 10, units: 36, postSplitBasisEntries: [] }]
            }
        ]);
    });

    it('expects a combined correction to scale a trade between two pending splits by the later split only', () => {
        const movements = [movement(1, '2026-01-05', 1, false), movement(2, '2026-02-10', 2, false), movement(3, '2026-03-10', 57, true)];

        expect(recogniseSplitAdjustments(TWO_SPLITS, movements).map(adjustment => [adjustment.entryId, adjustment.ratio])).toStrictEqual([
            [3, 40]
        ]);
    });

    it('recognises a correction for a trade entered after both splits at the price between them', () => {
        const intermediate = { ...movement(1, '2026-01-05', 4, false), createdDay: '2026-03-10', unitPrice: 25, adjustedPrice: 2.5 };

        expect(recogniseSplitAdjustments(TWO_SPLITS, [intermediate, movement(2, '2026-03-10', 36, true)])).toStrictEqual([
            {
                entryId: 2,
                day: '2026-03-10',
                splitDay: '2026-03-02',
                ratio: 10,
                units: 36,
                splits: [{ eventDate: '2026-03-02', value: 10, units: 36, postSplitBasisEntries: [] }]
            }
        ]);
    });

    it('expects each missing split from the units held on its own basis, including earlier expected corrections', () => {
        const movements = [movement(1, '2026-01-05', 1, false), movement(2, '2026-02-10', 2, false)];

        expect(expectSplitAdjustments(TWO_SPLITS, movements)).toStrictEqual([
            { day: '2026-02-02', units: 3 },
            { day: '2026-03-02', units: 54 }
        ]);
    });

    it('expects nothing for splits a recorded correction already covers', () => {
        const movements = [movement(1, '2026-01-05', 1, false), movement(2, '2026-02-10', 2, false), movement(3, '2026-03-10', 57, true)];

        expect(expectSplitAdjustments(TWO_SPLITS, movements)).toStrictEqual([
            { day: '2026-02-02', units: 0 },
            { day: '2026-03-02', units: 0 }
        ]);
    });
});
