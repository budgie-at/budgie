import { describe, expect, it } from '@effect/vitest';

import { sumNumbers } from '../src/@generic/utils/sum-numbers.util';
import { allocateSplitCorrections } from '../src/wealth/utils/allocate-split-corrections.util';
import { expectSplitAdjustments as expectCoveredSplitAdjustments } from '../src/wealth/utils/expect-split-adjustments.util';

import type { SplitMovementInterface } from '../src/wealth/interface/split-movement.interface';
import type { SplitType } from '../src/wealth/type/split.type';

const expectSplitAdjustments = (
    splits: readonly SplitType[],
    movements: readonly SplitMovementInterface[],
    ownAdjustments: readonly SplitMovementInterface[],
    coveredUntil: string | null = '2026-12-31'
) => expectCoveredSplitAdjustments(splits, movements, ownAdjustments, coveredUntil);

const movement = (entryId: number, day: string, units: number, isAdjustment: boolean): SplitMovementInterface => ({
    entryId,
    day,
    createdDay: day,
    updatedDay: day,
    units,
    isAdjustment,
    unitPrice: null,
    adjustedPrice: null,
    isPriceSettled: true
});

const tradeAt = (entryId: number, day: string, units: number, unitPrice: number): SplitMovementInterface => ({
    ...movement(entryId, day, units, false),
    unitPrice,
    adjustedPrice: 25
});

const TWO_DOUBLINGS = [
    { eventDate: '2026-02-02', value: 2 },
    { eventDate: '2026-03-02', value: 2 }
];

const TWO_SPLITS = [
    { eventDate: '2026-02-02', value: 4 },
    { eventDate: '2026-03-02', value: 10 }
];

describe('split correction allocation', () => {
    it('counts a small same-sign adjustment in the window of a split at face value, and never an opposite-sign one', () => {
        const splits = [{ eventDate: '2026-02-02', value: 2 }];
        const holding = movement(1, '2026-01-05', 0.5, false);
        const unitsFor = (units: number) =>
            allocateSplitCorrections(splits, [holding, movement(2, '2026-02-03', units, true)]).recognised.map(
                adjustment => adjustment.units
            );

        expect(unitsFor(0.05)).toStrictEqual([0.05]);
        expect(unitsFor(-0.1)).toStrictEqual([]);
    });

    it('treats a backdated buy as of unknown basis when its price is within tolerance of both bases of a small split', () => {
        const backdated = { ...movement(1, '2026-03-05', 100, false), createdDay: '2026-03-12', unitPrice: 97.7, adjustedPrice: 95.24 };

        expect(expectSplitAdjustments([{ eventDate: '2026-03-10', value: 1.05 }], [backdated], [])).toStrictEqual([
            { day: '2026-03-10', units: 0, isSettled: true }
        ]);
    });

    it('lets a late correction of either sign cover an earlier split of its own sign across a forward and a reverse split', () => {
        const splits = [
            { eventDate: '2026-02-02', value: 4 },
            { eventDate: '2026-03-02', value: 0.5 }
        ];
        const holding = movement(1, '2026-01-05', 10, false);
        const expectedFor = (...units: readonly number[]) =>
            expectSplitAdjustments(
                splits,
                [holding, ...units.map((correction, index) => movement(index + 2, '2026-03-10', correction, true))],
                []
            ).map(expected => expected.units);

        expect(expectedFor(30, -20)).toStrictEqual([0, 0]);
        expect(expectedFor(10)).toStrictEqual([20, -20]);
        expect(expectedFor(0)).toStrictEqual([30, -20]);
    });

    it('treats the cash in lieu left on an earlier split by a combined late correction as settled', () => {
        const splits = [
            { eventDate: '2026-02-02', value: 1.5 },
            { eventDate: '2026-03-02', value: 1.5 }
        ];
        const movements = [movement(1, '2026-01-05', 7, false), movement(2, '2026-03-10', 8, true)];

        expect(expectSplitAdjustments(splits, movements, []).map(expected => expected.units)).toStrictEqual([0, 0]);
    });

    it('expects the residual a hand correction leaves on a large holding when a backdated pre-split buy arrives, beyond cash in lieu', () => {
        const backdated = { ...movement(3, '2026-01-20', 10, false), createdDay: '2026-02-15', unitPrice: 100, adjustedPrice: 50 };
        const holding = [movement(1, '2026-01-05', 1000, false), movement(2, '2026-02-10', 1000, true), backdated];

        expect(expectSplitAdjustments([{ eventDate: '2026-02-02', value: 2 }], holding, [])).toStrictEqual([
            { day: '2026-02-02', units: 10, isSettled: true }
        ]);
    });

    it('holds a split back while its own adjustment for an unstored earlier split meets a correction after it', () => {
        const movements = [movement(1, '2026-01-05', 10, false), movement(2, '2026-03-09', 360, true)];
        const own = [movement(3, '2026-02-02', 30, true)];

        expect(expectSplitAdjustments([{ eventDate: '2026-03-02', value: 10 }], movements, own)).toStrictEqual([
            { day: '2026-03-02', units: 0, isSettled: false }
        ]);
    });

    it('holds a split back while a correction after it is dated past the stored market data', () => {
        const movements = [movement(1, '2026-01-05', 10, false), movement(2, '2026-03-09', 360, true)];
        const settledFor = (coveredUntil: string) =>
            expectSplitAdjustments([{ eventDate: '2026-02-02', value: 4 }], movements, [], coveredUntil).map(
                expected => expected.isSettled
            );

        expect(settledFor('2026-03-01')).toStrictEqual([false]);
        expect(settledFor('2026-03-31')).toStrictEqual([true]);
    });

    it('resolves one basis for a backdated buy across a forward and a reverse split, preferring no split on a tie', () => {
        const splits = [
            { eventDate: '2026-02-02', value: 2 },
            { eventDate: '2026-03-02', value: 0.5 }
        ];
        const backdated = { ...movement(1, '2026-01-05', 10, false), createdDay: '2026-03-10', unitPrice: 50, adjustedPrice: 50 };

        expect(expectSplitAdjustments(splits, [backdated], []).map(expected => expected.units)).toStrictEqual([0, 0]);
    });

    it('settles a later split only while every earlier split is settled too', () => {
        const splits = [
            { eventDate: '2026-02-02', value: 2 },
            { eventDate: '2026-03-02', value: 0.1 }
        ];
        const movements = [movement(1, '2026-01-05', 10, false), movement(2, '2026-02-10', 5, true)];
        const own = [movement(3, '2026-01-15', 10, true)];

        expect(expectSplitAdjustments(splits, movements, own, '2026-03-31').map(expected => expected.isSettled)).toStrictEqual([
            false,
            false
        ]);
    });

    it('keeps a closed position closed across a small reverse split when both trades were recorded before it', () => {
        const priced = (entryId: number, day: string, units: number) => ({
            ...movement(entryId, day, units, false),
            unitPrice: 90,
            adjustedPrice: 100
        });

        expect(
            expectSplitAdjustments(
                [{ eventDate: '2026-02-02', value: 0.9 }],
                [priced(1, '2026-01-05', 100), priced(2, '2026-01-10', -100)],
                [],
                '2026-03-31'
            ).map(expected => expected.units)
        ).toStrictEqual([0]);
    });

    it('applies a forward split to a buy recorded before it when a later reverse split makes both bases match its price', () => {
        const splits = [
            { eventDate: '2026-02-02', value: 2 },
            { eventDate: '2026-03-02', value: 0.5 }
        ];
        const movements = [
            { ...movement(1, '2026-01-05', 10, false), unitPrice: 100, adjustedPrice: 100 },
            { ...movement(2, '2026-02-15', -20, false), unitPrice: 50, adjustedPrice: 100 }
        ];

        expect(expectSplitAdjustments(splits, movements, [], '2026-03-31').map(expected => expected.units)).toStrictEqual([10, 0]);
    });

    it('applies a small forward split to a buy recorded before it', () => {
        const buy = { ...movement(1, '2026-01-05', 100, false), unitPrice: 100, adjustedPrice: 100 / 1.1 };

        expect(
            expectSplitAdjustments([{ eventDate: '2026-02-02', value: 1.1 }], [buy], [], '2026-03-31').map(expected => expected.units)
        ).toStrictEqual([10]);
    });

    it('holds every stored split back while a correction past the stored market data follows them, even beyond the next split', () => {
        const splits = [
            { eventDate: '2026-02-02', value: 2 },
            { eventDate: '2026-03-02', value: 2 }
        ];
        const movements = [movement(1, '2026-01-05', 10, false), movement(2, '2026-04-05', 40, true)];

        expect(expectSplitAdjustments(splits, movements, [], '2026-03-31').map(expected => expected.isSettled)).toStrictEqual([
            false,
            false
        ]);
    });

    it('holds a split back while a correction follows it on a device with no stored market data', () => {
        const movements = [movement(1, '2026-01-05', 10, false), movement(2, '2026-02-10', 10, true)];

        expect(
            expectSplitAdjustments([{ eventDate: '2026-02-02', value: 2 }], movements, [], null).map(expected => expected.isSettled)
        ).toStrictEqual([false]);
    });

    it('holds a split back while its own adjustment for an unstored split meets a costed trade before both', () => {
        const backdated = { ...movement(1, '2026-01-20', 10, false), createdDay: '2026-03-10', unitPrice: 100, adjustedPrice: 25 };
        const own = [movement(2, '2026-02-02', 10, true)];

        expect(
            expectSplitAdjustments([{ eventDate: '2026-03-02', value: 2 }], [backdated], own, '2026-03-31').map(
                expected => expected.isSettled
            )
        ).toStrictEqual([false]);
    });

    it('holds a split back while a correction follows the day of its own adjustment for an unstored later split', () => {
        const movements = [movement(1, '2025-12-20', 10, true), movement(2, '2026-03-09', 100, true)];
        const own = [movement(3, '2026-02-02', 30, true), movement(4, '2026-03-02', 360, true)];

        expect(
            expectSplitAdjustments([{ eventDate: '2026-02-02', value: 4 }], movements, own, '2026-03-31').map(
                expected => expected.isSettled
            )
        ).toStrictEqual([false]);
    });

    it('holds a split back while its own adjustment for an unstored split meets an uncosted backdated trade, but not a trade entered on time', () => {
        const own = [movement(3, '2026-02-02', -50, true), movement(4, '2026-03-02', 50, true)];
        const settledFor = (createdDay: string) =>
            expectSplitAdjustments(
                [{ eventDate: '2026-02-02', value: 0.5 }],
                [movement(1, '2025-12-20', 100, true), { ...movement(2, '2026-01-20', 10, false), createdDay }],
                own,
                '2026-03-31'
            ).map(expected => expected.isSettled);

        expect(settledFor('2026-03-10')).toStrictEqual([false]);
        expect(settledFor('2026-01-20')).toStrictEqual([true]);
    });

    it('holds a split back while a correction before it follows the day of its own adjustment for an unstored earlier split', () => {
        const movements = [movement(1, '2025-12-20', 10, true), movement(2, '2026-02-09', 30, true)];
        const expected = expectSplitAdjustments(
            [{ eventDate: '2026-03-02', value: 10 }],
            movements,
            [movement(3, '2026-02-02', 30, true)],
            '2026-03-31'
        );

        expect(expected.map(adjustment => adjustment.isSettled)).toStrictEqual([false]);
    });

    it('holds a split back while a trade before it was recorded after the market data this device stores', () => {
        const splits = [{ eventDate: '2026-02-02', value: 2 }];
        const settledFor = (unitPrice: number | null, coveredUntil: string) =>
            expectSplitAdjustments(
                splits,
                [
                    movement(1, '2026-01-05', 10, false),
                    movement(2, '2026-02-15', -20, false),
                    { ...movement(3, '2026-01-20', 10, false), createdDay: '2026-03-10', unitPrice, adjustedPrice: 100 }
                ],
                [],
                coveredUntil
            ).map(adjustment => adjustment.isSettled);

        expect(settledFor(100, '2026-02-28')).toStrictEqual([false]);
        expect(settledFor(null, '2026-02-28')).toStrictEqual([false]);
        expect(settledFor(100, '2026-03-31')).toStrictEqual([true]);
    });

    it('never lets a backdated sell entered on the post-split basis raise the pre-split holding', () => {
        const splits = [{ eventDate: '2026-02-02', value: 4 }];
        const lateSell = { ...tradeAt(2, '2026-01-20', -40, 25), createdDay: '2026-02-15' };

        expect(expectSplitAdjustments(splits, [lateSell], []).map(expected => expected.units)).toStrictEqual([0]);
        expect(
            expectSplitAdjustments(
                splits,
                [tradeAt(1, '2026-01-05', 10, 100), { ...lateSell, units: -60 }, movement(3, '2026-02-03', 30, true)],
                []
            ).map(expected => expected.units)
        ).toStrictEqual([0]);
    });

    it('closes a position whose earlier basis is sold down by a late sell entered on the basis between two splits', () => {
        const movements = [
            tradeAt(1, '2026-01-05', 10, 100),
            { ...tradeAt(2, '2026-01-20', -30, 50), createdDay: '2026-02-15' },
            tradeAt(3, '2026-02-10', 10, 50)
        ];
        const units = expectSplitAdjustments(TWO_DOUBLINGS, movements, []).map(expected => expected.units);

        expect(units).toStrictEqual([10, 0]);
        expect(sumNumbers([...movements.map(entry => entry.units), ...units])).toBe(0);
    });

    it('holds back an earlier split on a device whose later split is not settled locally while a correction after it carries back', () => {
        const splits = [...TWO_DOUBLINGS, { eventDate: '2026-04-02', value: 0.5 }];
        const lateTrade = { ...tradeAt(2, '2026-02-10', 10, 50), createdDay: '2026-04-10', adjustedPrice: 50 };
        const movements = [movement(1, '2026-01-05', 10, false), lateTrade, movement(3, '2026-03-10', 25, true)];
        const onDeviceA = expectSplitAdjustments(splits, movements, []);
        const onDeviceB = expectSplitAdjustments(
            TWO_DOUBLINGS,
            [movements[0], { ...lateTrade, adjustedPrice: 25 }, movements[2]],
            [],
            '2026-03-31'
        );

        expect(onDeviceA.map(({ units, isSettled }) => [units, isSettled])).toStrictEqual([
            [5, true],
            [0, true],
            [-20, true]
        ]);
        expect(onDeviceB[0]?.isSettled).toBe(false);
    });

    it('resolves an equal-factor price tie to the latest cut, so a later stored split cannot change an earlier one', () => {
        const splits = [
            { eventDate: '2026-02-02', value: 2 },
            { eventDate: '2026-03-02', value: 0.5 },
            { eventDate: '2026-04-02', value: 3 }
        ];
        const lateBuy = { ...tradeAt(1, '2026-01-05', 10, 100), createdDay: '2026-03-15' };
        const sell = movement(2, '2026-03-20', -10, false);
        const onDeviceA = expectSplitAdjustments(splits, [{ ...lateBuy, adjustedPrice: 100 / 3 }, sell], []);
        const onDeviceB = expectSplitAdjustments(splits.slice(0, 2), [{ ...lateBuy, adjustedPrice: 100 }, sell], []);

        expect(onDeviceA.slice(0, 2)).toStrictEqual(onDeviceB);
    });

    it('holds a split back while a pre-split trade edited after it is beyond the market data coverage', () => {
        const edited = { ...movement(1, '2026-01-05', 40, false), updatedDay: '2026-03-20' };

        expect(expectSplitAdjustments([{ eventDate: '2026-02-02', value: 4 }], [edited], [], '2026-02-28')[0]?.isSettled).toBe(false);
    });

    it('keeps a position closed across two splits when a backdated buy on the basis between them offsets an oversold earlier basis', () => {
        const movements = [
            tradeAt(1, '2026-01-05', 1, 100),
            { ...tradeAt(2, '2026-01-10', 2, 50), createdDay: '2026-02-15' },
            tradeAt(3, '2026-01-20', -2, 100)
        ];
        const units = expectSplitAdjustments(TWO_DOUBLINGS, movements, []).map(expected => expected.units);

        expect(units).toStrictEqual([-1, 0]);
        expect(sumNumbers([...movements.map(entry => entry.units), ...units])).toBe(0);
    });

    it('treats a fractional holding sold down to zero as empty, so a dust adjustment is never a split correction', () => {
        const splits = [{ eventDate: '2026-02-02', value: 2 }];
        const movements = [
            movement(1, '2026-01-05', 0.1, false),
            movement(2, '2026-01-06', 0.2, false),
            movement(3, '2026-01-07', -0.3, false),
            movement(4, '2026-02-03', 0.000_001, true)
        ];

        expect(allocateSplitCorrections(splits, movements).recognised).toStrictEqual([]);
    });

    it('shares the expected correction among same-sign adjustments in the window of a split in date order', () => {
        const splits = [{ eventDate: '2026-02-02', value: 2 }];
        const movements = [
            movement(1, '2026-01-05', 10, false),
            movement(2, '2026-02-03', 9.95, true),
            movement(3, '2026-02-04', 10, true)
        ];

        expect(
            allocateSplitCorrections(splits, movements).recognised.map(adjustment => [adjustment.entryId, adjustment.units])
        ).toStrictEqual([
            [2, 9.95],
            [3, 0.05]
        ]);
    });

    it('lets a correction after a later split cover an earlier split once the later split is fully corrected', () => {
        const splits = [
            { eventDate: '2026-02-02', value: 4 },
            { eventDate: '2026-03-02', value: 10 }
        ];
        const movements = [movement(1, '2026-01-05', 1, false), movement(2, '2026-03-10', 3, true), movement(3, '2026-03-11', 36, true)];

        expect(allocateSplitCorrections(splits, movements).recognised).toStrictEqual([
            {
                entryId: 2,
                day: '2026-03-10',
                splitDay: '2026-03-02',
                ratio: 10,
                units: 3,
                splits: [{ eventDate: '2026-03-02', value: 10, units: 3, postSplitBasisEntries: [] }]
            },
            {
                entryId: 3,
                day: '2026-03-11',
                splitDay: '2026-03-02',
                ratio: 40,
                units: 36,
                splits: [
                    { eventDate: '2026-02-02', value: 4, units: 3, postSplitBasisEntries: [] },
                    { eventDate: '2026-03-02', value: 10, units: 33, postSplitBasisEntries: [] }
                ]
            }
        ]);
    });

    it('expects a combined correction to scale a trade between two pending splits by the later split only', () => {
        const movements = [movement(1, '2026-01-05', 1, false), movement(2, '2026-02-10', 2, false), movement(3, '2026-03-10', 57, true)];

        expect(
            allocateSplitCorrections(TWO_SPLITS, movements).recognised.map(adjustment => [adjustment.entryId, adjustment.ratio])
        ).toStrictEqual([[3, 40]]);
    });

    it('recognises a correction for a trade entered after both splits at the price between them', () => {
        const intermediate = { ...movement(1, '2026-01-05', 4, false), createdDay: '2026-03-10', unitPrice: 25, adjustedPrice: 2.5 };

        expect(allocateSplitCorrections(TWO_SPLITS, [intermediate, movement(2, '2026-03-10', 36, true)]).recognised).toStrictEqual([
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
        const own = [movement(3, '2026-02-02', 10, true), movement(4, '2026-03-02', -5, true)];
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
            unitPrice: 100,
            adjustedPrice: 50
        };
        const movements = [movement(1, '2026-01-05', 10, false), movement(2, '2026-02-03', 10, true), backdated];
        const own = [movement(4, '2026-02-02', 5, true)];
        const expected = [{ day: '2026-02-02', units: 5, isSettled: true }];

        expect(expectSplitAdjustments(splits, movements, [])).toStrictEqual(expected);
        expect(expectSplitAdjustments(splits, movements, own)).toStrictEqual(expected);
    });

    it('counts a backdated trade of unknown basis on the side that never adds units on a reverse split', () => {
        const splits = [{ eventDate: '2026-02-02', value: 0.1 }];
        const backdated = (units: number) => ({
            ...movement(2, '2026-01-20', units, false),
            createdDay: '2026-03-01'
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
            createdDay: '2026-03-10'
        };

        expect(expectSplitAdjustments(laterSplit, [movement(1, '2026-01-05', 10, false), otherDeviceCorrection], [])).toStrictEqual([
            { day: '2026-03-02', units: 360, isSettled: true }
        ]);
    });

    it('holds back an earlier split while an unsettled trade before a later one leaves a correction after it unrecognised', () => {
        const unsettled = {
            ...movement(2, '2026-02-10', 5, false),
            createdDay: '2026-04-01',
            isPriceSettled: false
        };
        const combined = movement(3, '2026-03-09', 435, true);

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
        const sale = { ...movement(3, '2026-01-20', -5, false), createdDay: '2026-03-01' };
        const movements = [movement(1, '2026-01-05', 10, false), movement(2, '2026-02-09', 30, true), sale];

        expect(expectSplitAdjustments(splits, movements, [])).toStrictEqual([{ day: '2026-02-02', units: 0, isSettled: true }]);
    });

    it('counts its top-up for a split a hand correction recorded short, so the next hand correction is recognised', () => {
        const backdated = {
            ...movement(3, '2026-01-20', 2, false),
            createdDay: '2026-02-20',
            unitPrice: 100,
            adjustedPrice: 2.5
        };
        const movements = [
            movement(1, '2026-01-05', 10, false),
            movement(2, '2026-02-09', 30, true),
            backdated,
            movement(5, '2026-03-09', 432, true)
        ];
        const own = [movement(4, '2026-02-02', 6, true)];
        const supersededOwn = [movement(4, '2026-02-02', 36, true)];
        const expected = [
            { day: '2026-02-02', units: 6, isSettled: true },
            { day: '2026-03-02', units: 0, isSettled: true }
        ];

        expect(expectSplitAdjustments(TWO_SPLITS, movements, own)).toStrictEqual(expected);
        expect(expectSplitAdjustments(TWO_SPLITS, movements, supersededOwn)).toStrictEqual(expected);
    });

    it('counts its own adjustment for a split stored only on another device as held for a later split', () => {
        const laterSplit = [{ eventDate: '2026-03-02', value: 10 }];
        const own = [movement(2, '2026-02-02', 30, true)];

        expect(expectSplitAdjustments(laterSplit, [movement(1, '2026-01-05', 10, false)], own)).toStrictEqual([
            { day: '2026-03-02', units: 360, isSettled: true }
        ]);
    });
});
