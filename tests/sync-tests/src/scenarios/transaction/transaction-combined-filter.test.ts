import { DEFAULT_TRANSACTION_FILTER, LanguageEnum, PRECISION, TransactionTypeEnum, TransactionViewRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { TestLayer } from '../../harness';
import { seed } from '../../harness/seed/seed';

import type { TransactionFilterInterface } from '@budgie/contracts';

const buildSubsets = <Item>(items: readonly Item[]) =>
    items.reduce<Item[][]>((subsets, item) => subsets.concat(subsets.map(subset => subset.concat(item))), [[]]);

const seedCombinations = Effect.gen(function* () {
    const account = yield* seed.account();
    const otherAccount = yield* seed.account();
    const category = yield* seed.category('Filtered category');
    const otherCategory = yield* seed.category('Other category');
    const tag = yield* seed.tag('Filtered tag');

    const rows = buildSubsets(['account', 'category', 'amount', 'tag']);

    for (const [hour, traits] of rows.entries()) {
        const transaction = yield* seed.manualExpense({
            accountId: traits.includes('account') ? account.id : otherAccount.id,
            categoryId: traits.includes('category') ? category.id : otherCategory.id,
            amount: (traits.includes('amount') ? 10 : 100) * PRECISION,
            operatedAt: new Date(Date.UTC(2026, 2, 1, hour))
        });

        if (traits.includes('tag')) {
            yield* seed.transactionTag(transaction.id, tag.id);
        }
    }

    const singleFilters: Partial<TransactionFilterInterface>[] = [
        { accountIds: [account.id] },
        { types: [TransactionTypeEnum.EXPENSE] },
        { categoryIds: [category.id] },
        { tagIds: [tag.id] },
        { amount: { from: 5, to: 20 } }
    ];

    return singleFilters;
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
    it.effect('returns the intersection of single filters for every combination', () =>
        Effect.gen(function* () {
            const singleFilters = yield* seedCombinations;
            const singleIds = yield* Effect.forEach(singleFilters, filter => Effect.map(readFiltered(filter), result => result.ids));

            const [, ...subsets] = buildSubsets(singleFilters.map((filter, index) => ({ filter, ids: singleIds[index] })));

            for (const subset of subsets) {
                const [first, ...rest] = subset;
                const expected = first.ids.filter(id => rest.every(({ ids }) => ids.includes(id)));
                const combined: Partial<TransactionFilterInterface> = {};
                for (const { filter } of subset) {
                    Object.assign(combined, filter);
                }

                expect(yield* readFiltered(combined)).toEqual({ ids: expected, count: expected.length });
            }
        }).pipe(Effect.provide(TestLayer))
    );
});
