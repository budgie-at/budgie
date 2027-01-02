import { LanguageEnum, SettingsEntityTable, convertToMicroUnits } from '@budgie/contracts';
import { SpendingSummaryTool } from '@budgie/finance-chat';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    FINANCE_NOW,
    earn,
    financeToolTestLayer,
    freezeDateClock,
    juneAt,
    refreshAllBalances,
    runRefundScenario,
    seed,
    seedFinanceSnapshotFixture,
    spend,
    testDb,
    toFieldRecord
} from '../../harness';

const toolLayer = financeToolTestLayer(SpendingSummaryTool.layer);

const seedMerchantSnapshotWithMissingRate = Effect.fnUntraced(function* () {
    yield* seedFinanceSnapshotFixture();
    const instrument = yield* seed.instrument({ code: 'XTS', name: 'Test currency', symbol: 'X' });

    return yield* seed.account({ instrumentId: instrument.id });
});

describe('SPENDING_SUMMARY tool', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('groups this month expenses by category, largest first, and reports no amount when the filter names nothing', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ period: 'THIS_MONTH' });
            const unmatched = yield* tool.run({ period: 'THIS_MONTH', filter: 'biggest expenses' });

            expect(toFieldRecord(result.summary)).toEqual({ kind: 'expense', total: '€170.00' });
            expect(result.topCategoryShare).toBeCloseTo(130 / 170);
            expect(result.visual).toMatchObject({ total: 170_000_000 });
            expect(result.rows.map(toFieldRecord)).toEqual([
                { name: 'Food', amount: '€130.00' },
                { name: 'Transport', amount: '€40.00' }
            ]);
            expect(result).toMatchObject({ resolvedPeriod: '2026-06-01..2026-06-30', resolvedNames: [], note: null });
            expect(unmatched).toMatchObject({ rows: [], resolvedNames: [], resolvedPeriod: '2026-06-01..2026-06-30' });
            expect(unmatched.summary).toEqual([]);
            expect(unmatched.note).toBe('FILTER_NOT_FOUND');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('uses the same localized label for a missing category in the answer and chart', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            const { euroAccount } = yield* seedFinanceSnapshotFixture();

            yield* testDb.update(SettingsEntityTable).set({ language: LanguageEnum.DE });
            yield* spend(euroAccount.id, 1000000, 'Misc', juneAt(9));

            const result = yield* tool.run({ period: 'THIS_MONTH' });

            expect(result.topCategoryShare).toBeCloseTo(1000000 / 1000170, 7);
            expect(toFieldRecord(result.rows[0])['name']).toBe('Ohne Kategorie');
            expect(result.visual).toMatchObject({
                rows: [{ title: 'Ohne Kategorie' }, { title: 'Food' }, { title: 'Transport' }]
            });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('switches to income and labels uncategorized groups', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ period: 'THIS_MONTH', kind: 'INCOME' });
            const unmatched = yield* tool.run({ period: 'THIS_MONTH', kind: 'INCOME', filter: 'biggest expenses' });

            expect(toFieldRecord(result.summary)).toEqual({ kind: 'income', total: '€3,000.00' });
            expect(unmatched.summary).toEqual([]);
            expect(unmatched.rows).toEqual([]);
            expect(result.rows.map(toFieldRecord)).toEqual([{ name: 'Uncategorized', amount: '€3,000.00' }]);
            expect(result.visual).toMatchObject({ total: 3_000_000_000, rows: [{ title: 'Uncategorized', amount: 3_000_000_000 }] });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('narrows to a category by name and reports the resolved name', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ period: 'THIS_MONTH', filter: 'food' });

            expect(toFieldRecord(result.summary)['total']).toBe('€130.00');
            expect(result.rows.map(toFieldRecord)).toEqual([{ name: 'Food', amount: '€130.00' }]);
            expect(result.resolvedNames).toEqual(['Food']);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('returns candidates when several names match', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            yield* seedFinanceSnapshotFixture();
            yield* seed.category('Food delivery');

            const ambiguous = yield* tool.run({ period: 'THIS_MONTH', filter: 'foo' });

            expect(ambiguous.summary).toEqual([]);
            expect(ambiguous.rows.map(toFieldRecord)).toEqual(
                expect.arrayContaining([{ candidate: 'Food (category)' }, { candidate: 'Food delivery (category)' }])
            );
            expect(ambiguous.resolvedPeriod).toBe('2026-06-01..2026-06-30');
            expect(ambiguous.note).toBe('AMBIGUOUS_FILTER_ASK_USER');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('filters merchant groups by part of the shop name, also when no category, tag or account has it', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            yield* seedFinanceSnapshotFixture();

            const result = yield* tool.run({ period: 'THIS_MONTH', groupBy: 'MERCHANT', filter: 'silpo' });
            const byCategory = yield* tool.run({ period: 'THIS_MONTH', filter: 'silpo' });

            expect(toFieldRecord(result.summary)['total']).toBe('€120.00');
            expect(result.rows.map(toFieldRecord)).toEqual([{ name: 'Silpo', amount: '€120.00' }]);
            expect(result.resolvedNames).toEqual(['Silpo']);
            expect(result.visual).toBeNull();
            expect(byCategory).toEqual(result);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('requires rates only for matched merchants, including case variants in the fallback', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            const wallet = yield* seedMerchantSnapshotWithMissingRate();

            yield* seed.category('Silpo Rewards');
            yield* spend(wallet.id, 200, 'Unknown quote', juneAt(8));

            const query = { period: 'THIS_MONTH', groupBy: 'MERCHANT' };
            const selected = yield* tool.run({ ...query, filter: 'Silpo' });
            const fallback = yield* tool.run({ period: 'THIS_MONTH', filter: 'Silpo' });
            const absent = yield* tool.run({ ...query, filter: 'Other merchant' });

            expect(toFieldRecord(selected.summary)['total']).toBe('€120.00');
            expect(fallback).toEqual(selected);
            expect(absent.note).toBe('FILTER_NOT_FOUND');

            yield* spend(wallet.id, 30, 'SILPO ', juneAt(12));

            for (const result of [
                yield* tool.run(query),
                yield* tool.run({ ...query, filter: 'Unknown quote' }),
                yield* tool.run({ ...query, filter: 'Silpo' }),
                yield* tool.run({ period: 'THIS_MONTH', filter: 'Silpo' })
            ]) {
                expect(result).toMatchObject({ summary: [], rows: [], visual: null, note: 'CANNOT_CALCULATE_WITH_MISSING_EXCHANGE_RATES' });
            }
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('keeps separately valued income merchants available when another income rate is missing', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            const wallet = yield* seedMerchantSnapshotWithMissingRate();

            yield* earn(wallet.id, 100, 'Bonus', juneAt(9));

            const query = { period: 'THIS_MONTH', groupBy: 'MERCHANT', kind: 'INCOME' };
            const selected = yield* tool.run({ ...query, filter: 'ACME' });
            const missing = yield* tool.run({ ...query, filter: 'Bonus' });

            expect(toFieldRecord(selected.summary)['total']).toBe('€3,000.00');
            expect(missing.note).toBe('CANNOT_CALCULATE_WITH_MISSING_EXCHANGE_RATES');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('sums the entire year for the exact merchant before considering partial matches', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            const { euroAccount } = yield* seedFinanceSnapshotFixture();

            for (let day = 1; day <= 11; day += 1) {
                yield* spend(euroAccount.id, 5, day % 2 === 0 ? ' STARBUCKS ' : 'Starbucks', new Date(2026, 0, day, 12));
            }
            yield* seed.category('Starbucks Rewards');
            yield* seed.category('Starbucks cards');
            yield* spend(euroAccount.id, 900, 'Starbucks Express', juneAt(9));
            yield* spend(euroAccount.id, 800, 'Starbuck', juneAt(10));

            const result = yield* tool.run({ period: 'THIS_YEAR', groupBy: 'MERCHANT', filter: ' starbucks ' });

            expect(yield* tool.run({ period: 'THIS_YEAR', filter: 'Starbucks' })).toEqual(result);
            expect(result.resolvedNames).toEqual(['Starbucks']);
            expect(toFieldRecord(result.summary)['total']).toBe('€55.00');
            expect(result.rows.map(toFieldRecord)).toEqual([{ name: 'Starbucks', amount: '€55.00' }]);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('keeps a fully refunded exact merchant instead of substituting a similar name', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            const { account } = yield* runRefundScenario({
                expenseAmount: convertToMicroUnits(40),
                refundAmounts: [convertToMicroUnits(40)],
                expenseOperatedAt: juneAt(10),
                title: 'Starbucks'
            });

            yield* spend(account.id, 90, 'Starbucks Express', juneAt(12));
            yield* refreshAllBalances(testDb);

            const args = { period: 'THIS_MONTH', filter: 'STARBUCKS' };
            const selected = yield* tool.run({ ...args, groupBy: 'MERCHANT' });

            expect(selected.resolvedNames).toEqual(['Starbucks']);
            expect(toFieldRecord(selected.summary)['total']).toBe('$0.00');
            expect(yield* tool.run(args)).toEqual(selected);
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('preserves an empty category even when a merchant has the same name', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            const { euroAccount, transport } = yield* seedFinanceSnapshotFixture();
            const category = yield* seed.category('Cafes');
            yield* spend(euroAccount.id, 999, 'Cafes', juneAt(12), { categoryId: transport.id });

            const categoryResult = yield* tool.run({ period: 'THIS_MONTH', filter: 'Cafes' });
            const merchant = yield* tool.run({ period: 'THIS_MONTH', groupBy: 'MERCHANT', filter: 'Cafes' });

            expect(categoryResult).toMatchObject({
                resolvedNames: ['Cafes'],
                note: 'NO_MATCHING_TRANSACTIONS',
                spendingScope: { categoryId: category.id, groupBy: 'CATEGORY' },
                rows: []
            });
            expect(toFieldRecord(merchant.summary)['total']).toBe('€999.00');
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('reports the sum of multiple matching merchants without repeating their names in the source', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            const { euroAccount } = yield* seedFinanceSnapshotFixture();

            yield* spend(euroAccount.id, 30, 'Silpo Express', juneAt(14));

            const result = yield* tool.run({ period: 'THIS_MONTH', filter: 'silp' });

            expect(result.resolvedNames).toEqual([]);
            expect(toFieldRecord(result.summary)).toMatchObject({ group_by: 'MERCHANT', total: '€150.00' });
            expect(result.rows.map(row => toFieldRecord(row)['name'])).toEqual(['Silpo', 'Silpo Express']);
            expect(result.visual).toMatchObject({ total: 150_000_000 });
        }).pipe(Effect.provide(toolLayer))
    );

    it.effect('says so when the period has no transactions and ignores unknown arguments', () =>
        Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;

            yield* seedFinanceSnapshotFixture();

            const empty = yield* tool.run({ period: 'LAST_YEAR' });
            const expected = yield* tool.run({ period: 'THIS_MONTH' });
            const withExcessProperty = yield* tool.run({ period: 'THIS_MONTH', currency: 'USD' });

            expect(empty.rows).toEqual([]);
            expect(empty.note).toBe('NO_MATCHING_TRANSACTIONS');
            expect(toFieldRecord(empty.summary)['total']).toBe('€0.00');
            expect(withExcessProperty).toEqual(expected);
        }).pipe(Effect.provide(toolLayer))
    );
});
