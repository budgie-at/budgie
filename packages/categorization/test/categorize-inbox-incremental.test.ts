import { categorizeInboxEngineService, CategorizeInboxLabelKindEnum, categorizeInboxReuseService } from '@budgie/categorization';
import { TransactionTypeEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import type { CategorizeInboxRowInterface, LabelEvidenceRowInterface } from '@budgie/categorization';

const NOW = new Date('2026-11-07T00:00:00Z');
const DAY_MS = 86_400_000;
const MAX_AGE_DAYS = 365;

const row: CategorizeInboxRowInterface = {
    transactionId: 1,
    type: TransactionTypeEnum.EXPENSE,
    title: 'Billa',
    operatedAt: NOW,
    amount: 1_000_000,
    baseAmount: 1_000_000,
    baseInstrumentId: 1,
    instrumentSymbol: 'EUR',
    mccCategoryId: 1,
    categoryId: null,
    tagIds: [1],
    mcc: '5411',
    toIban: null
};
const changedRow: CategorizeInboxRowInterface = {
    transactionId: 2,
    type: TransactionTypeEnum.INCOME,
    title: 'Hofer',
    operatedAt: new Date(NOW.getTime() - DAY_MS),
    amount: 2_000_000,
    baseAmount: null,
    baseInstrumentId: 2,
    instrumentSymbol: 'USD',
    mccCategoryId: 2,
    categoryId: 5,
    tagIds: [2],
    mcc: '5812',
    toIban: 'AT61'
};
const evidence: LabelEvidenceRowInterface = {
    title: 'Billa',
    type: TransactionTypeEnum.EXPENSE,
    mccCategoryId: 1,
    labelId: 7,
    count: 5
};
const changedEvidence: LabelEvidenceRowInterface = {
    title: 'Hofer',
    type: TransactionTypeEnum.INCOME,
    mccCategoryId: 2,
    labelId: 8,
    count: 6
};

const ROWS = ['Billa', 'Hofer', 'Billa', 'Spar', 'Kaffee', 'Spar', 'ATM Wien', 'Kaffee Haus'].map((title, index) => ({
    ...row,
    transactionId: index + 1,
    title,
    operatedAt: new Date(NOW.getTime() - index * DAY_MS)
}));
const context = categorizeInboxEngineService.buildContext([evidence], 1, CategorizeInboxLabelKindEnum.CATEGORY);
const build = (rows: CategorizeInboxRowInterface[], buildContext = context, now = NOW) =>
    categorizeInboxEngineService.buildClusters(rows, buildContext, now);
const rebuild = (rows: CategorizeInboxRowInterface[], buildContext = context, now = NOW) =>
    categorizeInboxEngineService.buildClusters(categorizeInboxReuseService.reuseRows(ROWS, rows), buildContext, now, {
        clusters: build(ROWS),
        context,
        now: NOW
    });
const copy = (rows: CategorizeInboxRowInterface[]) => rows.map(item => ({ ...item, tagIds: [...item.tagIds] }));

describe('categorization/inbox-incremental', () => {
    it.effect('keeps the previous arrays when nothing changed', () => {
        expect(categorizeInboxReuseService.reuseRows(ROWS, copy(ROWS))).toBe(ROWS);
        const history = [evidence];
        expect(categorizeInboxReuseService.reuseEvidence(history, [{ ...evidence }])).toBe(history);
        expect(categorizeInboxReuseService.reuseEvidence(history, [evidence, changedEvidence])).toEqual([evidence, changedEvidence]);

        return Effect.void;
    });

    it.effect.each(Object.keys(row).filter(field => field !== 'transactionId'))('never reuses a payment whose %s changed', field => {
        const next = { ...row, ...Object.fromEntries(Object.entries(changedRow).filter(([key]) => key === field)) };
        const [reused] = categorizeInboxReuseService.reuseRows([row], [next]);

        expect(reused).toBe(next);

        return Effect.void;
    });

    it.effect.each(Object.keys(evidence))('never reuses evidence whose %s changed', field => {
        const next = [{ ...evidence, ...Object.fromEntries(Object.entries(changedEvidence).filter(([key]) => key === field)) }];

        expect(categorizeInboxReuseService.reuseEvidence([evidence], next)).toBe(next);

        return Effect.void;
    });

    it.effect.each<[string, CategorizeInboxRowInterface[]]>([
        ['assigned group', ROWS.filter(({ title }) => title !== 'Spar')],
        ['one payment assigned out of a group', ROWS.slice(1)],
        ['new payment in an existing group', [{ ...row, transactionId: 99, title: 'Hofer' }, ...ROWS]],
        ['older payment added to an existing group', [...ROWS, { ...row, transactionId: 99, title: 'Hofer', operatedAt: new Date(0) }]],
        ['payment added at the end of an existing group', [...ROWS, { ...row, transactionId: 99, title: 'Hofer' }]],
        ['new group', [{ ...row, transactionId: 99, title: 'Neu' }, ...ROWS]],
        ['renamed payment', ROWS.map(item => (item.transactionId === 2 ? { ...item, title: 'Billa' } : item))],
        ['reordered payments', [...ROWS].reverse()],
        ['everything assigned', []]
    ])('matches a full build after: %s', ([, rows]) => {
        expect(rebuild(copy(rows))).toEqual(build(rows));

        return Effect.void;
    });

    it.effect('merges many changed groups into the same order as a full sort', () => {
        const previousRows = Array.from({ length: 60 }, (_, index) => ({
            ...row,
            transactionId: index + 1,
            title: `Shop ${String.fromCharCode(97 + (index % 26))}${String.fromCharCode(97 + Math.floor(index / 26))}`,
            baseAmount: ((index * 37) % 11) * 1_000_000
        }));
        const rows = previousRows.map((item, index) => (index % 4 === 0 ? { ...item, baseAmount: ((index * 13) % 17) * 1_000_000 } : item));

        expect(
            categorizeInboxEngineService.buildClusters(rows, context, NOW, { clusters: build(previousRows), context, now: NOW })
        ).toEqual(build(rows));

        return Effect.void;
    });

    it.effect('rebuilds only the groups that changed', () => {
        const previous = build(ROWS);
        const rows = categorizeInboxReuseService.reuseRows(ROWS, copy(ROWS.slice(1)));
        const clusters = categorizeInboxEngineService.buildClusters(rows, context, NOW, { clusters: previous, context, now: NOW });

        expect(clusters.filter(cluster => !previous.includes(cluster)).map(({ displayTitle }) => displayTitle)).toEqual(['Billa']);

        return Effect.void;
    });

    it.effect('rescores every group when the evidence changed', () => {
        const nextContext = categorizeInboxEngineService.buildContext(
            [{ ...evidence, labelId: 9 }],
            1,
            CategorizeInboxLabelKindEnum.CATEGORY
        );

        expect(rebuild(ROWS, nextContext)).toEqual(build(ROWS, nextContext));

        return Effect.void;
    });

    it.effect('moves payments to Older when the day changes', () => {
        const nextYear = new Date(NOW.getTime() + (MAX_AGE_DAYS - 3) * DAY_MS);

        expect(rebuild(ROWS, context, nextYear)).toEqual(build(ROWS, context, nextYear));
        expect(rebuild(ROWS, context, nextYear)).not.toEqual(build(ROWS));

        return Effect.void;
    });

    it.effect('keeps the payment order between groups whose keys collate as equal', () => {
        const composed = { ...row, transactionId: 1, title: 'Bäckerei' };
        const decomposed = { ...row, transactionId: 2, title: 'Bäckerei'.normalize('NFD') };

        [composed, decomposed].forEach(changed => {
            [
                [composed, decomposed],
                [decomposed, composed]
            ].forEach(rows => {
                const previousRows = rows.map(item => (item === changed ? { ...item, amount: 5 } : item));
                const clusters = categorizeInboxEngineService.buildClusters(
                    categorizeInboxReuseService.reuseRows(previousRows, rows),
                    context,
                    NOW,
                    { clusters: build(previousRows), context, now: NOW }
                );

                expect(clusters.map(({ displayTitle }) => displayTitle)).toEqual(rows.map(({ title }) => title));
            });
        });

        return Effect.void;
    });

    it.effect('orders reused and rebuilt groups with equal titles as a full build does', () => {
        const previousRows = ['Bäckerei', 'Bäckerei'.normalize('NFD'), 'Café', 'Café'.normalize('NFD')].map((title, index) => ({
            ...row,
            transactionId: index + 1,
            title
        }));
        const [first, second, third, fourth] = previousRows;
        const rows = [second, first, fourth, { ...third, instrumentSymbol: 'USD' }];

        expect(
            categorizeInboxEngineService.buildClusters(categorizeInboxReuseService.reuseRows(previousRows, rows), context, NOW, {
                clusters: build(previousRows),
                context,
                now: NOW
            })
        ).toEqual(build(rows));

        return Effect.void;
    });
});
