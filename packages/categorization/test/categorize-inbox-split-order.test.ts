import { buildUncategorizedFilters } from '@app/transaction/utils/build-uncategorized-filters.util';
import {
    buildRulePrefillActions,
    CategorizeInboxLabelKindEnum,
    categorizeInboxEngineService,
    TransactionCategorizeInboxRepository
} from '@budgie/categorization';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { TestLayer, testDb, testSeedService } from './harness/test-context';

import type { CategorizeInboxRowInterface } from '@budgie/categorization';

const operatedAt = new Date('2026-12-02T10:00:00Z');

const seedSplitExpenses = Effect.gen(function* () {
    const account = yield* testSeedService.account();
    const household = yield* testSeedService.category('Household');
    const groceries = yield* testSeedService.category('Groceries');

    yield* Effect.forEach(
        Array.from({ length: 30 }, (_, index) => index),
        index =>
            testSeedService.manualExpense({
                accountId: account.id,
                amount: 1_000_000 + index,
                operatedAt: new Date(Date.UTC(2026, 0, 1 + index)),
                title: `Other ${index}`,
                categoryId: household.id
            })
    );

    const splits = yield* Effect.forEach([0, 1], () =>
        testSeedService.manualExpense({
            accountId: account.id,
            amount: 100_000_000,
            entries: [
                { amount: 70_000_000, categoryId: groceries.id },
                { amount: 30_000_000, categoryId: household.id }
            ],
            operatedAt,
            title: 'Split Market'
        })
    );

    return { splits, household: household.id, groceries: groceries.id };
});

const readSplitRows = Effect.gen(function* () {
    const repository = yield* TransactionCategorizeInboxRepository;
    const filtered = yield* Effect.forEach([{ startDate: '2026-12-01', endDate: '2026-12-30' }, { amountFrom: 1 }], params =>
        repository.findUntaggedRows(buildUncategorizedFilters(params))
    );

    return filtered.map(rows => rows.filter(row => row.title === 'Split Market'));
});

const toSelection = (rows: CategorizeInboxRowInterface[]) => {
    const [cluster] = categorizeInboxEngineService.buildClusters(
        rows,
        categorizeInboxEngineService.buildContext([], 1, CategorizeInboxLabelKindEnum.TAG),
        operatedAt
    );

    return {
        amounts: cluster.rows.map(row => [row.transactionId, row.amount]),
        prefillCategoryId: buildRulePrefillActions(null, [], cluster.rows, []).categoryId
    };
};

describe('categorization/inbox-split-order', () => {
    it.effect('keeps split entries and the selection in place when statistics are refreshed', () =>
        Effect.gen(function* () {
            const { splits, household, groceries } = yield* seedSplitExpenses;
            const expectedEntries = [...splits].reverse().flatMap(transaction => [
                [transaction.id, 70_000_000, groceries],
                [transaction.id, 30_000_000, household]
            ]);
            const shipped = yield* readSplitRows;

            yield* testDb.$client.unsafe('PRAGMA optimize');

            const refreshed = yield* readSplitRows;

            for (const rows of [...shipped, ...refreshed]) {
                expect(rows.map(row => [row.transactionId, row.amount, row.categoryId])).toEqual(expectedEntries);
            }

            expect(refreshed.map(toSelection)).toEqual(shipped.map(toSelection));
        }).pipe(Effect.provide(TestLayer))
    );
});
