import {
    CategoryEntityTable,
    CategoryRepository,
    HOUSEHOLD_SYNC_ZONE,
    LanguageEnum,
    LENDING_CATEGORY_ID,
    PERSONAL_SYNC_ZONE,
    TransactionEntryEntityTable
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { explainQueryPlan, seed, testDb, TestLayer } from '../../harness';

const expense = Effect.fnUntraced(function* (accountId: number, categoryId: number | null, times: number, isDeleted = false) {
    for (let index = 0; index < times; index += 1) {
        const transaction = yield* seed.manualExpense({ accountId, amount: 1_000_000, operatedAt: new Date('2026-01-01'), categoryId });
        if (isDeleted) {
            yield* testDb
                .update(TransactionEntryEntityTable)
                .set({ deletedAt: new Date() })
                .where(eq(TransactionEntryEntityTable.transactionId, transaction.id));
        }
    }
});

const seedUsage = Effect.gen(function* () {
    const account = yield* seed.account();
    const unused = yield* seed.category('Zzusage unused');
    const deletedOnly = yield* seed.category('Zzusage deleted only');
    const tieFirst = yield* seed.category('Zzusage tie first');
    const tieSecond = yield* seed.category('Zzusage tie second');
    const popular = yield* seed.category('Zzusage popular');
    const household = yield* seed.category('Zzusage household');
    yield* testDb.update(CategoryEntityTable).set({ syncZone: HOUSEHOLD_SYNC_ZONE }).where(eq(CategoryEntityTable.id, household.id));
    yield* expense(account.id, deletedOnly.id, 5, true);
    yield* expense(account.id, tieSecond.id, 2);
    yield* expense(account.id, tieFirst.id, 2);
    yield* expense(account.id, tieFirst.id, 3, true);
    yield* expense(account.id, popular.id, 3);
    yield* expense(account.id, household.id, 4);
    yield* expense(account.id, null, 2);
    yield* expense(account.id, LENDING_CATEGORY_ID, 1);

    return { unused, deletedOnly, tieFirst, tieSecond, popular, household };
});

const searchIds = Effect.fnUntraced(function* (
    search: string,
    language: LanguageEnum = LanguageEnum.EN,
    includeDefault: boolean = true,
    syncZone: string = PERSONAL_SYNC_ZONE
) {
    const categoryRepository = yield* CategoryRepository;
    const results = yield* categoryRepository.findBySearchQuery(search, includeDefault, language, syncZone);

    return results.map(category => category.id);
});

describe('category/category-search-usage', () => {
    it.effect('orders by live entry count then id, keeping unused and deleted-only categories at zero', () =>
        Effect.gen(function* () {
            const { unused, deletedOnly, tieFirst, tieSecond, popular, household } = yield* seedUsage;
            const expected = [popular.id, tieFirst.id, tieSecond.id, unused.id, deletedOnly.id];

            expect(yield* searchIds('zzusage')).toStrictEqual(expected);
            expect(yield* searchIds('zz%usage')).toStrictEqual(expected);
            expect(yield* searchIds('zzusage', LanguageEnum.EN, false)).toStrictEqual(expected);
            expect(yield* searchIds('zzusage', LanguageEnum.EN, true, HOUSEHOLD_SYNC_ZONE)).toStrictEqual([household.id]);
            expect(yield* searchIds('zzusage missing')).toStrictEqual([]);

            const everything = yield* searchIds('  ');
            const used = [popular.id, tieFirst.id, tieSecond.id, LENDING_CATEGORY_ID];
            const rest = everything.slice(used.length);

            expect(everything.slice(0, used.length)).toStrictEqual(used);
            expect(rest).toStrictEqual([...rest].sort((left, right) => left - right));
            expect(rest).toContain(unused.id);
            expect(everything).not.toContain(household.id);
            expect(yield* searchIds('', LanguageEnum.EN, false)).toStrictEqual(expected);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('orders translated matches by usage and returns the translated title', () =>
        Effect.gen(function* () {
            const categoryRepository = yield* CategoryRepository;
            const account = yield* seed.account();
            const before = yield* searchIds('по', LanguageEnum.UK);

            expect(before).toContain(LENDING_CATEGORY_ID);
            expect(before[0]).not.toBe(LENDING_CATEGORY_ID);

            yield* expense(account.id, LENDING_CATEGORY_ID, 2);
            const after = yield* categoryRepository.findBySearchQuery('по', true, LanguageEnum.UK);

            expect(after[0]).toMatchObject({ id: LENDING_CATEGORY_ID, title: 'Надані позики' });
            expect(after.map(category => category.id)).toStrictEqual([
                LENDING_CATEGORY_ID,
                ...before.filter(id => id !== LENDING_CATEGORY_ID)
            ]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('ranks matches found only by English title or only by tag', () =>
        Effect.gen(function* () {
            const account = yield* seed.account();
            const english = yield* seed.category('Альфа');
            const tagged = yield* seed.category('Бета');
            yield* testDb.update(CategoryEntityTable).set({ titleEn: 'Zzhidden English' }).where(eq(CategoryEntityTable.id, english.id));
            yield* testDb
                .update(CategoryEntityTable)
                .set({ titleTags: 'other, zzhidden tag' })
                .where(eq(CategoryEntityTable.id, tagged.id));
            yield* expense(account.id, tagged.id, 1);

            expect(yield* searchIds('zzhidden')).toStrictEqual([tagged.id, english.id]);
            expect(yield* searchIds('zzhidden english')).toStrictEqual([english.id]);
            expect(yield* searchIds('zzhidden tag')).toStrictEqual([tagged.id]);
        }).pipe(Effect.provide(TestLayer))
    );

    it.effect('counts only the entries of each matched category', () =>
        Effect.gen(function* () {
            yield* seedUsage;
            const categoryRepository = yield* CategoryRepository;

            for (const search of ['', 'zzusage']) {
                const steps = yield* explainQueryPlan(categoryRepository.findBySearchQuery(search, true, LanguageEnum.EN));
                const entrySteps = steps.filter(step => step.includes('transaction_entries'));

                expect(entrySteps).toHaveLength(1);
                expect(entrySteps[0]).toMatch(/^SEARCH transaction_entries .*\(category_id=\?/u);
            }
        }).pipe(Effect.provide(TestLayer))
    );
});
