import { describe, expect, it } from '@effect/vitest';

import { expectSplitAdjustments } from '../src/wealth/utils/expect-split-adjustments.util';
import { recogniseSplitAdjustments } from '../src/wealth/utils/recognise-split-adjustments.util';

import type { SplitMovementInterface } from '../src/wealth/interface/split-movement.interface';

const movement = (entryId: number, day: string, units: number, isAdjustment: boolean): SplitMovementInterface => ({
    entryId,
    day,
    createdDay: day,
    createdAt: Date.parse(day),
    units,
    isAdjustment,
    unitPrice: null,
    adjustedPrice: null,
    isPriceSettled: true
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

        expect(expectSplitAdjustments(TWO_SPLITS, movements, [])).toStrictEqual([
            { day: '2026-02-02', units: 3, isSettled: true },
            { day: '2026-03-02', units: 54, isSettled: true }
        ]);
    });

    it('expects nothing for splits a recorded correction already covers', () => {
        const movements = [movement(1, '2026-01-05', 1, false), movement(2, '2026-02-10', 2, false), movement(3, '2026-03-10', 57, true)];

        expect(expectSplitAdjustments(TWO_SPLITS, movements, [])).toStrictEqual([
            { day: '2026-02-02', units: 0, isSettled: true },
            { day: '2026-03-02', units: 0, isSettled: true }
        ]);
    });

    it('counts its own correction for an earlier split as held, so a hand correction for a later split is recognised', () => {
        const movements = [movement(1, '2026-01-05', 10, false), movement(2, '2026-03-10', 360, true)];

        expect(expectSplitAdjustments(TWO_SPLITS, movements, [movement(3, '2026-02-02', 30, true)])).toStrictEqual([
            { day: '2026-02-02', units: 30, isSettled: true },
            { day: '2026-03-02', units: 0, isSettled: true }
        ]);
    });

    it('stops counting its own correction for a split once a hand correction records that split too', () => {
        const movements = [movement(1, '2026-01-05', 10, false), movement(2, '2026-03-01', 30, true), movement(3, '2026-03-10', 360, true)];

        expect(expectSplitAdjustments(TWO_SPLITS, movements, [movement(4, '2026-02-02', 30, true)])).toStrictEqual([
            { day: '2026-02-02', units: 0, isSettled: true },
            { day: '2026-03-02', units: 0, isSettled: true }
        ]);
    });

    it('treats a buy recorded before the split but priced in post-split units as bought after the split', () => {
        const splits = [{ eventDate: '2026-02-02', value: 4 }];
        const priced = (unitPrice: number) => ({ ...movement(2, '2026-01-06', 30, false), unitPrice, adjustedPrice: 2.5 });

        expect(expectSplitAdjustments(splits, [movement(1, '2026-01-05', 10, false), priced(2.5)], [])).toStrictEqual([
            { day: '2026-02-02', units: 30, isSettled: true }
        ]);
        expect(expectSplitAdjustments(splits, [movement(1, '2026-01-05', 10, false), priced(10)], [])).toStrictEqual([
            { day: '2026-02-02', units: 120, isSettled: true }
        ]);
    });

    it('recognises a hand correction that settled a fractional share in cash on a forward split', () => {
        const splits = [{ eventDate: '2026-02-02', value: 1.5 }];
        const movements = [movement(1, '2026-01-05', 7, false), movement(2, '2026-02-03', 3, true)];

        expect(expectSplitAdjustments(splits, movements, [])).toStrictEqual([{ day: '2026-02-02', units: 0, isSettled: true }]);
    });

    it('recognises a hand correction that settled a fractional share in cash on a reverse split', () => {
        const splits = [{ eventDate: '2026-02-02', value: 0.1 }];
        const movements = [movement(1, '2026-01-05', 15, false), movement(2, '2026-02-03', -14, true)];

        expect(expectSplitAdjustments(splits, movements, [])).toStrictEqual([{ day: '2026-02-02', units: 0, isSettled: true }]);
    });

    it('expects nothing for a split when the units held before it net to zero or below', () => {
        const splits = [{ eventDate: '2026-02-02', value: 4 }];
        const movements = [movement(1, '2026-01-05', 5, false), movement(2, '2026-01-06', -10, false)];

        expect(expectSplitAdjustments(splits, movements, [])).toStrictEqual([{ day: '2026-02-02', units: 0, isSettled: true }]);
    });

    it('marks a split unsettled while a trade before it lacks the price that decides its basis', () => {
        const movements = [movement(1, '2026-01-05', 10, false), { ...movement(2, '2026-02-10', 2, false), isPriceSettled: false }];
        const unsettled = { ...movement(3, '2026-01-06', 2, false), createdDay: '2026-03-10', isPriceSettled: false };

        expect(expectSplitAdjustments(TWO_SPLITS, movements, []).map(adjustment => adjustment.isSettled)).toStrictEqual([true, false]);
        expect(expectSplitAdjustments(TWO_SPLITS, [...movements, unsettled], []).map(adjustment => adjustment.isSettled)).toStrictEqual([
            false,
            false
        ]);
    });

    it('counts a backdated sale of unknown basis as sold before the split, so the correction never grows', () => {
        const splits = [{ eventDate: '2026-02-02', value: 2 }];
        const sale = (unitPrice: number) => ({
            ...movement(2, '2026-01-06', -5, false),
            createdDay: '2026-03-01',
            createdAt: Date.parse('2026-03-01'),
            unitPrice,
            adjustedPrice: 50
        });
        const unitsFor = (unitPrice: number) =>
            expectSplitAdjustments(splits, [movement(1, '2026-01-05', 10, false), sale(unitPrice)], []).map(adjustment => adjustment.units);

        expect(unitsFor(150)).toStrictEqual([5]);
        expect(unitsFor(100)).toStrictEqual([5]);
        expect(unitsFor(50)).toStrictEqual([10]);
    });

    it('corrects the rest of a recorded reverse split once it applies an earlier split the hand correction left out', () => {
        const splits = [
            { eventDate: '2026-02-02', value: 2 },
            { eventDate: '2026-03-02', value: 0.5 }
        ];
        const movements = [movement(1, '2026-01-05', 10, false), movement(2, '2026-03-10', -5, true)];
        const own = [
            { ...movement(3, '2026-02-02', 10, true), createdAt: Date.parse('2026-03-11') },
            { ...movement(4, '2026-03-02', -5, true), createdAt: Date.parse('2026-03-11') }
        ];
        const expected = [
            { day: '2026-02-02', units: 10, isSettled: true },
            { day: '2026-03-02', units: -5, isSettled: true }
        ];

        expect(expectSplitAdjustments(splits, movements, [])).toStrictEqual(expected);
        expect(expectSplitAdjustments(splits, movements, own)).toStrictEqual(expected);
    });

    it('keeps a hand correction recognised when a backdated buy arrives later, and adds only the difference', () => {
        const splits = [{ eventDate: '2026-02-02', value: 2 }];
        const backdated = {
            ...movement(3, '2026-01-06', 5, false),
            createdDay: '2026-03-01',
            createdAt: Date.parse('2026-03-01'),
            unitPrice: 100,
            adjustedPrice: 50
        };
        const movements = [movement(1, '2026-01-05', 10, false), movement(2, '2026-02-03', 10, true), backdated];
        const own = [{ ...movement(4, '2026-02-02', 5, true), createdAt: Date.parse('2026-03-02') }];
        const expected = [{ day: '2026-02-02', units: 5, isSettled: true }];

        expect(expectSplitAdjustments(splits, movements, [])).toStrictEqual(expected);
        expect(expectSplitAdjustments(splits, movements, own)).toStrictEqual(expected);
    });

    it('counts a backdated trade of unknown basis on the side that never adds units on a reverse split', () => {
        const splits = [{ eventDate: '2026-02-02', value: 0.1 }];
        const backdated = (units: number) => ({
            ...movement(2, '2026-01-20', units, false),
            createdDay: '2026-03-01',
            createdAt: Date.parse('2026-03-01')
        });
        const unitsFor = (units: number) =>
            expectSplitAdjustments(splits, [movement(1, '2026-01-05', 100, false), backdated(units)], []).map(
                adjustment => adjustment.units
            );

        expect(unitsFor(5)).toStrictEqual([-94.5]);
        expect(unitsFor(-5)).toStrictEqual([-90]);
    });

    it('counts an adjustment dated before a split at face value, even when the split it records is unknown here', () => {
        const laterSplit = [{ eventDate: '2026-03-02', value: 10 }];
        const otherDeviceCorrection = {
            ...movement(2, '2026-02-02', 30, true),
            createdDay: '2026-03-10',
            createdAt: Date.parse('2026-03-10')
        };

        expect(expectSplitAdjustments(laterSplit, [movement(1, '2026-01-05', 10, false), otherDeviceCorrection], [])).toStrictEqual([
            { day: '2026-03-02', units: 360, isSettled: true }
        ]);
    });

    it('holds back an earlier split while an unsettled trade before a later one leaves a correction after it unrecognised', () => {
        const unsettled = {
            ...movement(2, '2026-02-10', 5, false),
            createdDay: '2026-04-01',
            createdAt: Date.parse('2026-04-01'),
            isPriceSettled: false
        };
        const combined = { ...movement(3, '2026-03-09', 435, true), createdAt: Date.parse('2026-04-02') };

        expect(
            expectSplitAdjustments(TWO_SPLITS, [movement(1, '2026-01-05', 10, false), unsettled, combined], []).map(
                adjustment => adjustment.isSettled
            )
        ).toStrictEqual([false, false]);
        expect(
            expectSplitAdjustments(TWO_SPLITS, [movement(1, '2026-01-05', 10, false), unsettled], []).map(
                adjustment => adjustment.isSettled
            )
        ).toStrictEqual([true, false]);
    });

    it('never writes a correction against the direction of the split when a backdated sale shrinks a recognised one', () => {
        const splits = [{ eventDate: '2026-02-02', value: 4 }];
        const sale = { ...movement(3, '2026-01-20', -5, false), createdDay: '2026-03-01', createdAt: Date.parse('2026-03-01') };
        const movements = [movement(1, '2026-01-05', 10, false), movement(2, '2026-02-09', 30, true), sale];

        expect(expectSplitAdjustments(splits, movements, [])).toStrictEqual([{ day: '2026-02-02', units: 0, isSettled: true }]);
    });
});
