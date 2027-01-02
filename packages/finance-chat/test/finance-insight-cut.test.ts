import {
    AccountRepository,
    CategoryIconSourceEnum,
    CategoryRepository,
    DEFAULT_SETTINGS,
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
import * as Schema from 'effect/Schema';
import * as TestClock from 'effect/testing/TestClock';

import { FINANCE_INSIGHT_FACTS } from '../src/engine/constant/finance-insight-facts.constant';
import { FinanceInsightRequest } from '../src/engine/constant/finance-insight-request.constant';
import { FinanceInsightKindEnum } from '../src/engine/enum/finance-insight-kind.enum';
import { FinanceSpendingQuery } from '../src/query/service/finance-spending-query.service';
import { FinanceChatHostConfig } from '../src/tool/service/finance-chat-host-config.service';
import { FinanceNameResolverService } from '../src/tool/service/finance-name-resolver.service';
import { FinanceToolContextService } from '../src/tool/service/finance-tool-context.service';
import { SpendingSummaryTool } from '../src/tool/service/spending-summary-tool.service';

import { TestDbLayer } from './test-context';

import type { CategoryEntityInterface } from '@budgie/contracts';

const now = new Date(2026, 2, 30, 12);
const today = '2026-03-30';
const category = (title: string, id: number): CategoryEntityInterface => ({
    title,
    id: id + 1,
    isDefault: false,
    isSystemCategory: false,
    parentId: null,
    icon: UserIconNameEnum.Home,
    iconSource: CategoryIconSourceEnum.AUTO,
    titleSearch: title.toLowerCase(),
    titleEn: null,
    titleTags: null,
    tagsGeneratedAt: null,
    syncId: null,
    syncZone: PERSONAL_SYNC_ZONE,
    deletedAt: null,
    createdAt: now,
    updatedAt: now
});

const cut = (expense: number, percent: number, titles = ['Restaurants'], merchant = '') => {
    const layer = Layer.effect(SpendingSummaryTool, SpendingSummaryTool.make).pipe(
        Layer.provide([
            Layer.effect(FinanceToolContextService, FinanceToolContextService.make),
            Layer.effect(FinanceNameResolverService, FinanceNameResolverService.make)
        ]),
        Layer.provide([
            Layer.succeed(FinanceChatHostConfig, { defaultInstrument: { id: 1, symbol: '€', code: 'EUR' }, defaultDecimalPlaces: 2 }),
            Layer.mock(SettingsRepository)({
                getSettings: () =>
                    Effect.succeed({
                        ...DEFAULT_SETTINGS,
                        language: LanguageEnum.EN,
                        createdAt: now,
                        updatedAt: now,
                        defaultInstrumentId: null,
                        showCents: false
                    })
            }),
            Layer.mock(InstrumentRepository)({ findById: () => Effect.undefined }),
            Layer.mock(CategoryRepository)({ findBySearchQuery: () => Effect.succeed(titles.map(category)) }),
            Layer.mock(TagRepository)({ findBySearchQuery: () => Effect.succeed([]) }),
            Layer.mock(AccountRepository)({ findBySearchQuery: () => Effect.succeed([]) }),
            Layer.mock(FinanceSpendingQuery)({
                byMerchant: () => Effect.succeed([{ title: merchant, id: null, amount: expense, transactionCount: 1, isValued: true }]),
                checkedTotals: filters =>
                    Effect.sync(() => {
                        expect(filters.asOf).toEqual(new Date(2026, 2, 30, 23, 59, 59, 999));
                        expect(filters.date?.to).toEqual(filters.asOf);

                        return { expense, income: expense - 10_000, incomeComplete: true, expenseComplete: true, hasActivity: true };
                    })
            })
        ])
    );

    return Effect.gen(function* () {
        yield* TestClock.setTime(now.getTime());
        const tool = yield* SpendingSummaryTool;

        return yield* tool.run({ period: 'THIS_MONTH', filter: 'restaurant' });
    }).pipe(
        Effect.provide([layer, TestDbLayer, Layer.succeed(FinanceInsightRequest, { kind: FinanceInsightKindEnum.CUT, today, percent })])
    );
};

describe('Category spending cut', () => {
    it.effect('uses the exact name first and accepts only an unambiguous inflection as a fallback', () =>
        Effect.gen(function* () {
            const exact = yield* cut(30_000, 50, ['Restaurant', 'Restaurants']);
            const plural = yield* cut(30_000, 50);
            const compound = yield* cut(30_000, 50, ['Restaurants & Cafes']);

            expect(exact[FINANCE_INSIGHT_FACTS]).toEqual({ outcome: 'CUT', percent: 50 });
            expect(yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(exact)).not.toContain('"outcome"');
            expect(exact.resolvedNames).toEqual(['Restaurant']);
            expect(plural.resolvedNames).toEqual(['Restaurants']);
            expect(compound.resolvedNames).toEqual(['Restaurants & Cafes']);

            for (const ambiguous of [
                cut(30_000, 50, ['Restaurants', 'Restaurants & Cafes']),
                cut(30_000, 50, ['Restaurant rewards']),
                cut(30_000, 50, ['Restaurants', 'Restaurants'])
            ]) {
                const result = yield* ambiguous;

                expect(result.insightText).toContain('exact category name');
                expect(result.insightScope).toBeUndefined();
            }
        })
    );

    it.effect('explains merchant collisions without asking for the same name again', () =>
        Effect.gen(function* () {
            for (const title of ['Restaurant', 'Restaurants']) {
                const result = yield* cut(30_000, 50, [title], 'Restaurant');

                expect(result.insightText).toBe('That name matches both a merchant and an expense category. I can’t calculate this cut.');
                expect(result.insightScope).toBeUndefined();
                expect(result.visual).toBeNull();
                expect(result.resolvedNames).toEqual([]);
                expect(result.periods).toEqual([]);
            }
        })
    );

    it.effect('rounds once to cents, crosses zero and preserves cents even when hidden', () =>
        Effect.gen(function* () {
            const half = yield* cut(30_000, 50);

            expect(half.insightText).toContain('Actual savings · -€0.01');
            expect(half.insightText?.split('\n').slice(0, 2)).toEqual([
                'You would save €0.02 more, bringing net savings to €0.01.',
                '50% less spending on Restaurants, all else unchanged.'
            ]);
            expect(half.insightText).toContain('Original category spending · €0.03');

            const rounded = yield* cut(10_000, 1);
            const large = yield* cut(9_000_000_000_010_000, 100);

            expect(rounded.insightText).toContain('After rounding, the cut would add €0.00. Net savings would stay at -€0.01.');
            expect(large.insightText).toContain('You would save €9,000,000,000.01 more, bringing net savings to €9,000,000,000.00.');
        })
    );
});
