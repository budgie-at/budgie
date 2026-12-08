import {
    AccountRepository,
    CategoryIconSourceEnum,
    CategoryRepository,
    DEFAULT_SETTINGS,
    DEFAULT_TRANSACTION_FILTER,
    InstrumentRepository,
    LanguageEnum,
    PERSONAL_SYNC_ZONE,
    SettingsRepository,
    TagRepository,
    UserIconNameEnum
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isEmptyArray } from '@rnw-community/shared';

import { FinanceSpendingQuery } from '../src/query/service/finance-spending-query.service';
import { FINANCE_TOOL_NOTE } from '../src/tool/constant/finance-tool-text.constant';
import { FinanceChatHostConfig } from '../src/tool/service/finance-chat-host-config.service';
import { FinanceNameResolverService } from '../src/tool/service/finance-name-resolver.service';
import { FinanceToolContextService } from '../src/tool/service/finance-tool-context.service';
import { SpendingSummaryTool } from '../src/tool/service/spending-summary-tool.service';
import { matchesFinanceName } from '../src/tool/utils/matches-finance-name.util';

import { TestDbLayer } from './test-context';

import type { CategoryEntityInterface, SettingsEntityInterface, TagEntityInterface } from '@budgie/contracts';

const BASE_ENTITY = {
    createdAt: new Date(0),
    updatedAt: new Date(0),
    deletedAt: null,
    syncId: null,
    syncZone: PERSONAL_SYNC_ZONE
};

const makeCategory = (id: number, title: string, titleEn: string | null = null): CategoryEntityInterface => ({
    ...BASE_ENTITY,
    id,
    title,
    titleSearch: title.toLowerCase(),
    titleEn,
    titleTags: null,
    tagsGeneratedAt: null,
    icon: UserIconNameEnum.Home,
    iconSource: CategoryIconSourceEnum.AUTO,
    parentId: null,
    isDefault: false,
    isSystemCategory: false
});

const makeTag = (id: number, title: string): TagEntityInterface => ({
    ...BASE_ENTITY,
    id,
    title,
    titleSearch: title.toLowerCase(),
    titleEn: null,
    titleTags: null,
    tagsGeneratedAt: null
});

const UKRAINIAN_SETTINGS: SettingsEntityInterface = {
    ...DEFAULT_SETTINGS,
    language: LanguageEnum.UK,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    defaultInstrumentId: null
};

describe('FINANCE_TOOL_NOTE', () => {
    it('uses only machine-readable uppercase status tokens with no English prose', () => {
        for (const value of Object.values(FINANCE_TOOL_NOTE)) {
            expect(value).toMatch(/^[A-Z0-9_]+$/u);
        }
    });
});

describe('matchesFinanceName', () => {
    it('matches exact, substring and Ukrainian inflected stems', () => {
        expect(matchesFinanceName('Дружина', 'дружину')).toBe(true);
        expect(matchesFinanceName('Дитина', 'дитину')).toBe(true);
        expect(matchesFinanceName('Продукти', 'продуктів')).toBe(true);
        expect(matchesFinanceName('Подарунок дружині', 'дружину')).toBe(true);
        expect(matchesFinanceName('Food & Drinks', 'food')).toBe(true);
        expect(matchesFinanceName('Транспорт', 'кава')).toBe(false);
        expect(matchesFinanceName('', 'food')).toBe(false);
    });
});

const resolveWithMocks = (
    query: string,
    mocks: {
        readonly findCategories: (query: string) => Effect.Effect<ReturnType<typeof makeCategory>[]>;
        readonly findTags: (query: string) => Effect.Effect<ReturnType<typeof makeTag>[]>;
    }
) => {
    const layer = Layer.effect(FinanceNameResolverService, FinanceNameResolverService.make).pipe(
        Layer.provide(
            Layer.mergeAll(
                Layer.mock(CategoryRepository)({ findBySearchQuery: mocks.findCategories }),
                Layer.mock(TagRepository)({ findBySearchQuery: mocks.findTags }),
                Layer.mock(AccountRepository)({ findBySearchQuery: () => Effect.succeed([]) })
            )
        ),
        Layer.provideMerge(TestDbLayer)
    );

    return Effect.flatMap(FinanceNameResolverService, resolver =>
        resolver.resolveFilters(query, DEFAULT_TRANSACTION_FILTER, LanguageEnum.UK)
    ).pipe(Effect.provide(layer));
};

describe('FinanceNameResolverService', () => {
    it.effect('uses stem-prefix SQL fallback to find inflected Ukrainian categories', () =>
        Effect.gen(function* () {
            const queriedTerms: string[] = [];
            const category = makeCategory(10, 'Дружина');

            const outcome = yield* resolveWithMocks('дружину', {
                findCategories: query => {
                    queriedTerms.push(query);

                    return Effect.succeed(category.title.toLowerCase().includes(query.toLowerCase()) ? [category] : []);
                },
                findTags: () => Effect.succeed([])
            });

            expect(queriedTerms).toEqual(['дружину', 'дружи']);
            expect(outcome).toMatchObject({
                isResolved: true,
                name: 'Дружина',
                unmatchedName: null,
                filters: { categoryIds: [10] }
            });
        })
    );

    it.effect('prefers an exact tag match over a loose category match', () =>
        Effect.gen(function* () {
            const looseCategory = makeCategory(1, "Сім'я та дружина");
            const exactTag = makeTag(2, 'Дружина');

            const outcome = yield* resolveWithMocks('Дружина', {
                findCategories: () => Effect.succeed([looseCategory]),
                findTags: () => Effect.succeed([exactTag])
            });

            expect(outcome).toMatchObject({
                isResolved: true,
                name: 'Дружина',
                filters: { tagIds: [2] }
            });
        })
    );
});

describe('SpendingSummaryTool merchant fallback', () => {
    it.effect('falls back to unrestricted merchant rows when a resolved category has no transactions', () => {
        const emptyCategory = makeCategory(7, 'Дружина');
        const byCategoryFilters: (readonly number[] | null)[] = [];
        const layer = Layer.effect(SpendingSummaryTool, SpendingSummaryTool.make).pipe(
            Layer.provide(Layer.effect(FinanceToolContextService, FinanceToolContextService.make)),
            Layer.provide(Layer.effect(FinanceNameResolverService, FinanceNameResolverService.make)),
            Layer.provide(
                Layer.mergeAll(
                    Layer.succeed(FinanceChatHostConfig, {
                        defaultInstrument: { id: 1, code: 'UAH', symbol: '₴' },
                        defaultDecimalPlaces: 2
                    }),
                    Layer.mock(SettingsRepository)({ getSettings: () => Effect.succeed(UKRAINIAN_SETTINGS) }),
                    Layer.mock(InstrumentRepository)({ findById: () => Effect.undefined }),
                    Layer.mock(CategoryRepository)({ findBySearchQuery: () => Effect.succeed([emptyCategory]) }),
                    Layer.mock(TagRepository)({ findBySearchQuery: () => Effect.succeed([]) }),
                    Layer.mock(AccountRepository)({ findBySearchQuery: () => Effect.succeed([]) }),
                    Layer.mock(FinanceSpendingQuery)({
                        byCategory: (_kind, filters) => {
                            byCategoryFilters.push(filters.categoryIds);

                            return Effect.succeed([]);
                        },
                        byMerchant: (_kind, filters) =>
                            Effect.succeed(
                                isEmptyArray(filters.categoryIds ?? [])
                                    ? [{ id: null, title: 'Переказ дружині', amount: 250_000_000, transactionCount: 2 }]
                                    : []
                            ),
                        byAccount: () => Effect.succeed([]),
                        byTag: () => Effect.succeed([]),
                        totals: () => Effect.succeed({ expense: 0, income: 0 }),
                        findTransactions: () => Effect.succeed([])
                    })
                )
            ),
            Layer.provideMerge(TestDbLayer)
        );

        return Effect.gen(function* () {
            const tool = yield* SpendingSummaryTool;
            const result = yield* tool.run({ period: 'THIS_MONTH', filter: 'дружину' });

            expect(byCategoryFilters).toEqual([[7]]);
            expect(result.note).toBeNull();
            expect(result.summary).toEqual([
                { key: 'kind', value: 'expense' },
                { key: 'total', value: '₴250.00' }
            ]);
            expect(result.rows).toEqual([
                [
                    { key: 'name', value: 'Переказ дружині' },
                    { key: 'amount', value: '₴250.00' },
                    { key: 'count', value: '2' }
                ]
            ]);
            expect(result.resolvedNames).toEqual(['дружину']);
        }).pipe(Effect.provide(layer));
    });
});
