import { DEFAULT_TRANSACTION_FILTER, LanguageEnum, PRECISION, TransactionTypeEnum, TransactionViewRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { TestLayer } from '../../harness';
import { explainQueryPlan } from '../../harness/db/explain-query-plan';
import { seed } from '../../harness/seed/seed';

import type { TransactionFilterInterface } from '@budgie/contracts';

interface FilterCase<Value> {
    readonly value: Value;
    readonly trait: string;
}

const buildSubsets = <Item>(items: readonly Item[]) =>
    items.reduce<Item[][]>((subsets, item) => subsets.concat(subsets.map(subset => subset.concat(item))), [[]]);

const ROWID_CROSS_PRODUCT = 'AND rowid=?';

const HOURS = { from: 16, to: 47 };

const buildFilterCases = (accountId: number, categoryId: number, tagId: number) => {
    const cases: { [Key in keyof TransactionFilterInterface]: FilterCase<NonNullable<TransactionFilterInterface[Key]>> } = {
        accountIds: { value: [accountId], trait: 'account' },
        types: { value: [TransactionTypeEnum.EXPENSE], trait: 'expense' },
        categoryIds: { value: [categoryId], trait: 'category' },
        tagIds: { value: [tagId], trait: 'tag' },
        amount: { value: { from: 5, to: 20 }, trait: 'amount' },
        date: { value: { from: new Date(Date.UTC(2026, 2, 1, HOURS.from)), to: new Date(Date.UTC(2026, 2, 1, HOURS.to)) }, trait: 'date' }
    };

    return Object.entries(cases).map(([key, { value, trait }]) => ({ filter: { [key]: value }, trait }));
};

const mergeFilters = (filters: readonly Partial<TransactionFilterInterface>[]) => {
    const merged: Partial<TransactionFilterInterface> = {};
    for (const filter of filters) {
        Object.assign(merged, filter);
    }

    return merged;
};

const seedCombinations = Effect.gen(function* () {
    const account = yield* seed.account();
    const otherAccount = yield* seed.account();
    const category = yield* seed.category('Filtered category');
    const otherCategory = yield* seed.category('Other category');
    const tag = yield* seed.tag('Filtered tag');

    const rows: { id: number; traits: string[] }[] = [];

    for (const [hour, traits] of buildSubsets(['account', 'expense', 'category', 'amount', 'tag', 'date']).entries()) {
        const operatedAt = new Date(Date.UTC(2026, 2, 1, hour));
        const transaction = yield* seed.manualExpense({
            accountId: traits.includes('account') ? account.id : otherAccount.id,
            categoryId: traits.includes('category') ? category.id : otherCategory.id,
            amount: (traits.includes('amount') ? 10 : 100) * PRECISION,
            type: traits.includes('expense') ? TransactionTypeEnum.EXPENSE : TransactionTypeEnum.INCOME,
            operatedAt
        });

        if (traits.includes('tag')) {
            yield* seed.transactionTag(transaction.id, tag.id);
        }

        const isInDateRange = hour >= HOURS.from && hour <= HOURS.to;
        rows.unshift({ id: transaction.id, traits: traits.filter(trait => trait !== 'date').concat(isInDateRange ? ['date'] : []) });
    }

    return { rows, filterCases: buildFilterCases(account.id, category.id, tag.id) };
});

const readFiltered = (filter: Partial<TransactionFilterInterface>) =>
    Effect.gen(function* () {
        const repository = yield* TransactionViewRepository;
        const fullFilter = { ...DEFAULT_TRANSACTION_FILTER, ...filter };
        const page = yield* repository.getAll(100, fullFilter, LanguageEnum.EN);
        const [total] = yield* repository.countAll(fullFilter);

        return { ids: page.map(transaction => transaction.id), count: total.value };
    });

describe('transaction/transaction-combined-filter', () => {
    it.effect('returns the rows matching every filter of each combination', () =>
        Effect.gen(function* () {
            const { rows, filterCases } = yield* seedCombinations;
            const [, ...subsets] = buildSubsets(filterCases);

            for (const subset of subsets) {
                const expected = rows.filter(row => subset.every(({ trait }) => row.traits.includes(trait))).map(row => row.id);

                expect(yield* readFiltered(mergeFilters(subset.map(({ filter }) => filter)))).toEqual({
                    ids: expected,
                    count: expected.length
                });
            }
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('never looks up rows by the product of two id lists', () =>
        Effect.gen(function* () {
            const repository = yield* TransactionViewRepository;
            const [, ...subsets] = buildSubsets(buildFilterCases(1, 1, 1));

            for (const subset of subsets) {
                const filter = { ...DEFAULT_TRANSACTION_FILTER, ...mergeFilters(subset.map(({ filter }) => filter)) };
                const plan = [
                    ...(yield* explainQueryPlan(repository.getAll(21, filter, LanguageEnum.EN))),
                    ...(yield* explainQueryPlan(repository.countAll(filter)))
                ];

                expect(plan.filter(step => step.includes(ROWID_CROSS_PRODUCT))).toEqual([]);
            }
        }).pipe(Effect.provide(TestLayer))
    );
});
