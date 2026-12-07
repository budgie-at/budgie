import { describe, expect, it } from '@effect/vitest';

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

describe('split adjustment recognition', () => {
    it('never takes a small or opposite-sign adjustment for a split of a fractional holding', () => {
        const splits = [{ eventDate: '2026-02-02', value: 2 }];
        const holding = movement(1, '2026-01-05', 0.5, false);

        expect(recogniseSplitAdjustments(splits, [holding, movement(2, '2026-02-03', 0.05, true)])).toStrictEqual([]);
        expect(recogniseSplitAdjustments(splits, [holding, movement(2, '2026-02-03', -0.1, true)])).toStrictEqual([]);
    });

    it('counts a correction already recognised for an earlier split in the units held at a later one', () => {
        const splits = [
            { eventDate: '2026-02-02', value: 4 },
            { eventDate: '2026-03-02', value: 10 }
        ];
        const movements = [movement(1, '2026-01-05', 1, false), movement(2, '2026-03-10', 3, true), movement(3, '2026-03-11', 36, true)];

        expect(recogniseSplitAdjustments(splits, movements)).toStrictEqual([
            { entryId: 2, day: '2026-03-10', splitDay: '2026-02-02', ratio: 4, units: 3, postSplitBasisEntries: [] },
            { entryId: 3, day: '2026-03-11', splitDay: '2026-03-02', ratio: 10, units: 36, postSplitBasisEntries: [] }
        ]);
    });
});
