import {
    RecurringSeriesSourceEnum,
    PRECISION,
    RecurringCadenceUnitEnum,
    RecurringSeriesKindEnum,
    RecurringSeriesUserStateEnum
} from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { matchRecurringTransactions } from '../src/series/recurring-matcher';

import type { RecurringChargeInterface } from '../src/interface/recurring-charge.interface';
import type { RecurringMatchSeriesInterface } from '../src/interface/recurring-match-series.interface';

const charge = (transactionId: number, date: Date, amount: number, title = 'NETFLIX', accountId = 1): RecurringChargeInterface => ({
    transactionId,
    operatedAt: date,
    title,
    comment: '',
    defaultAmount: amount * PRECISION,
    nativeAmount: amount * PRECISION,
    instrumentId: 1,
    counterpartyIban: null,
    kind: RecurringSeriesKindEnum.EXPENSE,
    accountId,
    categoryId: null
});

const entry = (
    id: number,
    overrides: Partial<RecurringMatchSeriesInterface['series']> = {},
    extras: Partial<Omit<RecurringMatchSeriesInterface, 'series'>> = {}
): RecurringMatchSeriesInterface => ({
    series: {
        source: RecurringSeriesSourceEnum.MANUAL,
        id,
        kind: RecurringSeriesKindEnum.EXPENSE,
        merchantKey: 'EXPENSE|1|NETFLIX',
        title: 'Streaming',
        categoryId: null,
        accountId: null,
        userState: RecurringSeriesUserStateEnum.CONFIRMED,
        cadenceUnit: RecurringCadenceUnitEnum.MONTH,
        cadenceInterval: 1,
        anchorDate: new Date(2026, 4, 5),
        endsAt: null,
        defaultAmount: 12 * PRECISION,
        ...overrides
    },
    linkedIdentities: new Set(),
    occupiedCycles: new Set(),
    excludedTransactionIds: new Set(),
    ...extras
});

const June = (day: number) => new Date(2026, 5, day, 12);

it.effect('links a charge to the nearest cycle within tolerance and ignores charges outside it', () =>
    Effect.sync(() => {
        const matches = matchRecurringTransactions([charge(1, June(7), 12), charge(2, June(20), 12)], [entry(1)]);

        expect(matches.map(match => [match.seriesId, match.transactionId])).toEqual([[1, 1]]);
        expect(matches[0].cycleDate).toEqual(new Date(2026, 5, 5));
    })
);

it.effect('links nothing when the closest amounts tie across series', () =>
    Effect.sync(() => {
        const matches = matchRecurringTransactions(
            [charge(1, June(5), 15)],
            [entry(1, { defaultAmount: 10 * PRECISION }), entry(2, { defaultAmount: 20 * PRECISION })]
        );

        expect(matches).toEqual([]);
    })
);

it.effect('prefers the series with the closest amount', () =>
    Effect.sync(() => {
        const matches = matchRecurringTransactions(
            [charge(1, June(5), 18)],
            [entry(1, { defaultAmount: 10 * PRECISION }), entry(2, { defaultAmount: 20 * PRECISION })]
        );

        expect(matches.map(match => match.seriesId)).toEqual([2]);
    })
);

it.effect('leaves a charge unlinked when the closest series is dismissed', () =>
    Effect.sync(() => {
        const matches = matchRecurringTransactions(
            [charge(1, June(5), 18)],
            [
                entry(1, { defaultAmount: 10 * PRECISION }),
                entry(2, { defaultAmount: 20 * PRECISION, userState: RecurringSeriesUserStateEnum.DISMISSED })
            ]
        );

        expect(matches).toEqual([]);
    })
);

it.effect('links at most one charge per series cycle', () =>
    Effect.sync(() => {
        const twoInCycle = matchRecurringTransactions([charge(1, June(5), 12), charge(2, June(6), 30)], [entry(1)]);
        const occupied = matchRecurringTransactions(
            [charge(3, June(5), 12)],
            [entry(1, {}, { occupiedCycles: new Set([new Date(2026, 5, 5).getTime()]) })]
        );

        expect(twoInCycle.map(match => match.transactionId)).toEqual([1]);
        expect(occupied).toEqual([]);
    })
);

it.effect('links the lowest id of interchangeable twins and nothing for distinguishable ties', () =>
    Effect.sync(() => {
        const twins = matchRecurringTransactions([charge(9, June(5), 12), charge(4, June(5), 12)], [entry(1)]);
        const otherAccount = matchRecurringTransactions([charge(9, June(5), 12), charge(4, June(5), 12, 'NETFLIX', 2)], [entry(1)]);

        expect(twins.map(match => match.transactionId)).toEqual([4]);
        expect(otherAccount).toEqual([]);
    })
);

it.effect('respects excluded pairs, the account restriction and endsAt', () =>
    Effect.sync(() => {
        const excluded = matchRecurringTransactions([charge(1, June(5), 12)], [entry(1, {}, { excludedTransactionIds: new Set([1]) })]);
        const otherAccount = matchRecurringTransactions([charge(1, June(5), 12, 'NETFLIX', 2)], [entry(1, { accountId: 1 })]);
        const sameAccount = matchRecurringTransactions([charge(1, June(5), 12, 'NETFLIX', 2)], [entry(1, { accountId: 2 })]);
        const ended = matchRecurringTransactions([charge(1, June(5), 12)], [entry(1, { endsAt: new Date(2026, 4, 5) })]);

        expect(excluded).toEqual([]);
        expect(otherAccount).toEqual([]);
        expect(sameAccount).toHaveLength(1);
        expect(ended).toEqual([]);
    })
);

it.effect('matches an empty merchant key by title and learns the key from the first link', () =>
    Effect.sync(() => {
        const matches = matchRecurringTransactions(
            [charge(1, June(5), 12, 'NETFLIX.COM 866-579'), charge(2, new Date(2026, 6, 5, 12), 12, 'NETFLIX.COM 866-579')],
            [entry(1, { merchantKey: '', title: 'Netflix' })]
        );
        const unrelated = matchRecurringTransactions(
            [charge(3, June(5), 12, 'SPOTIFY')],
            [entry(1, { merchantKey: '', title: 'Netflix' })]
        );

        expect(matches.map(match => match.merchantKey)).toEqual(['EXPENSE|1|NETFLIX COM', null]);
        expect(unrelated).toEqual([]);
    })
);

it.effect('matches by the identity of a linked transaction', () =>
    Effect.sync(() => {
        const matches = matchRecurringTransactions(
            [charge(1, June(5), 12, 'NETFLIX INTERNATIONAL')],
            [entry(1, { merchantKey: 'EXPENSE|1|STREAMING' }, { linkedIdentities: new Set(['EXPENSE|1|NETFLIX INTERNATIONAL']) })]
        );

        expect(matches).toHaveLength(1);
    })
);

it.effect('applies the custom cadence window for every 5 weeks and every 4 months', () =>
    Effect.sync(() => {
        const fiveWeeks = entry(1, { cadenceUnit: RecurringCadenceUnitEnum.WEEK, cadenceInterval: 5, anchorDate: new Date(2026, 4, 1) });
        const fourMonths = entry(2, { cadenceUnit: RecurringCadenceUnitEnum.MONTH, cadenceInterval: 4, anchorDate: new Date(2026, 0, 10) });
        const fiveWeeksNear = matchRecurringTransactions([charge(1, new Date(2026, 5, 12, 12), 12)], [fiveWeeks]);
        const fiveWeeksFar = matchRecurringTransactions([charge(2, new Date(2026, 5, 13, 12), 12)], [fiveWeeks]);
        const fourMonthsNear = matchRecurringTransactions([charge(3, new Date(2026, 4, 22, 12), 12)], [fourMonths]);
        const fourMonthsFar = matchRecurringTransactions([charge(4, new Date(2026, 4, 23, 12), 12)], [fourMonths]);

        expect(fiveWeeksNear).toHaveLength(1);
        expect(fiveWeeksFar).toEqual([]);
        expect(fourMonthsNear).toHaveLength(1);
        expect(fourMonthsFar).toEqual([]);
    })
);

it.effect('rejects unrelated large purchases and substring titles', () =>
    Effect.sync(() => {
        expect(matchRecurringTransactions([charge(1, June(5), 200)], [entry(1)])).toEqual([]);
        expect(matchRecurringTransactions([charge(1, June(5), 12, 'PARENTS')], [entry(1, { title: 'RENT', merchantKey: '' })])).toEqual([]);
        expect(
            matchRecurringTransactions([charge(1, June(5), 12, 'RENT PAYMENT')], [entry(1, { title: 'RENT', merchantKey: '' })])
        ).toHaveLength(1);
    })
);

it.effect('allows manual utility drift while rejecting unrelated purchases even with variable history', () =>
    Effect.sync(() => {
        const utility = entry(1, { merchantKey: 'EXPENSE|1|EVN', defaultAmount: 80 * PRECISION });
        expect(matchRecurringTransactions([charge(1, June(5), 95, 'EVN')], [utility])).toHaveLength(1);
        expect(matchRecurringTransactions([charge(2, June(5), 150, 'EVN')], [utility])).toHaveLength(1);
        expect(matchRecurringTransactions([charge(3, June(5), 200, 'EVN')], [{ ...utility, isVariable: true }])).toEqual([]);
    })
);

it.effect('links a payment of a different amount when the payee has one series and keeps the tight limit between siblings', () =>
    Effect.sync(() => {
        const detected = { source: RecurringSeriesSourceEnum.DETECTED, defaultAmount: 1000 * PRECISION };
        expect(matchRecurringTransactions([charge(1, June(9), 1200)], [entry(1, detected)])).toHaveLength(1);
        expect(matchRecurringTransactions([charge(2, June(9), 2500)], [entry(1, detected)])).toEqual([]);
        expect(
            matchRecurringTransactions(
                [charge(3, June(5), 4.5)],
                [
                    entry(1, { source: RecurringSeriesSourceEnum.DETECTED, defaultAmount: 3 * PRECISION }),
                    entry(2, { source: RecurringSeriesSourceEnum.DETECTED, defaultAmount: 11 * PRECISION })
                ]
            )
        ).toEqual([]);
    })
);

it.effect('links an untitled payment to the series of its category', () =>
    Effect.sync(() => {
        const untitled = { ...charge(1, June(13), 1200, ''), categoryId: 7 };
        const family = entry(1, {
            source: RecurringSeriesSourceEnum.DETECTED,
            merchantKey: 'EXPENSE|1|MAMA|1000000000',
            categoryId: 7,
            anchorDate: new Date(2026, 4, 9),
            defaultAmount: 1000 * PRECISION
        });
        expect(matchRecurringTransactions([untitled], [family]).map(match => match.seriesId)).toEqual([1]);
        expect(matchRecurringTransactions([{ ...untitled, categoryId: 8 }], [family])).toEqual([]);
        expect(matchRecurringTransactions([{ ...untitled, categoryId: null }], [family])).toEqual([]);
        expect(matchRecurringTransactions([{ ...untitled, counterpartyIban: 'AT611904300234573201' }], [family])).toEqual([]);
    })
);

it.effect('counts a series once when its merchant key and linked transactions share an identity', () =>
    Effect.sync(() => {
        const matches = matchRecurringTransactions(
            [charge(1, June(5), 20)],
            [entry(1, {}, { linkedIdentities: new Set(['EXPENSE|1|NETFLIX', 'EXPENSE|1|NETFLIX COM']) })]
        );

        expect(matches.map(match => match.seriesId)).toEqual([1]);
    })
);

it.effect('weighs a title-matched series together with keyed series of the same payee', () =>
    Effect.sync(() => {
        const keyless = entry(2, { merchantKey: '', title: 'Netflix', defaultAmount: 20 * PRECISION });

        expect(matchRecurringTransactions([charge(1, June(5), 19)], [entry(1), keyless]).map(match => match.seriesId)).toEqual([2]);
        expect(matchRecurringTransactions([charge(2, June(5), 16)], [entry(1), keyless])).toEqual([]);
    })
);

it.effect('matches a charge without an identity by category only, keyed or not', () =>
    Effect.sync(() => {
        const anonymous = { ...charge(1, June(5), 12, ''), categoryId: 7 };
        const matches = matchRecurringTransactions(
            [anonymous, { ...anonymous, transactionId: 2, categoryId: null }],
            [entry(1, { categoryId: 7 }), entry(2, { merchantKey: '', title: 'Netflix' })]
        );

        expect(matches).toEqual([{ seriesId: 1, transactionId: 1, cycleDate: new Date(2026, 5, 5), merchantKey: null }]);
        expect(matchRecurringTransactions([anonymous], [entry(2, { merchantKey: '', categoryId: 7 })])).toHaveLength(1);
    })
);

it.effect('never matches a category id that is not equal to itself', () =>
    Effect.sync(() => {
        const anonymous = { ...charge(1, June(5), 12, ''), categoryId: Number.NaN };

        expect(matchRecurringTransactions([anonymous], [entry(1, { categoryId: Number.NaN })])).toEqual([]);
    })
);

it.effect('ranks title-matched and keyed series in their input order', () =>
    Effect.sync(() => {
        const keyless = entry(2, { merchantKey: '', title: 'Netflix' });
        const keyed = entry(1, { source: RecurringSeriesSourceEnum.DETECTED, defaultAmount: Number.NaN }, { isVariable: true });

        expect(matchRecurringTransactions([charge(1, June(5), 12)], [keyless, keyed]).map(match => match.seriesId)).toEqual([2]);
    })
);

it.effect('applies normalization, comments and exclusions on the title and category fallbacks', () =>
    Effect.sync(() => {
        const keyless = entry(1, { merchantKey: '', title: 'Kyivstar', categoryId: 7 });
        const cyrillic = charge(1, June(5), 12, 'Київстар');
        const commented = { ...charge(1, June(5), 12, ''), comment: 'Київстар' };
        const anonymous = { ...charge(1, June(5), 12, ''), categoryId: 7 };
        const excluded = { ...keyless, excludedTransactionIds: new Set([1]) };
        const linked = { ...keyless, linkedIdentities: new Set(['EXPENSE|1|NETFLIX']) };

        expect(matchRecurringTransactions([cyrillic], [keyless]).map(match => match.merchantKey)).toEqual(['EXPENSE|1|KYIVSTAR']);
        expect(matchRecurringTransactions([commented], [keyless])).toHaveLength(1);
        expect(matchRecurringTransactions([cyrillic], [excluded])).toEqual([]);
        expect(matchRecurringTransactions([anonymous], [excluded])).toEqual([]);
        expect(matchRecurringTransactions([charge(1, June(5), 12)], [linked])).toEqual([]);
    })
);
