import { buildSuggestedBudgetTemplate, buildSuggestedBudgetTemplateResolution, resolveGenericBudgetTemplate } from '@budgie/budget';
import { describe, expect, it } from '@effect/vitest';

const HUNDRED_MICRO_UNITS = 100_000_000;
const FIFTY_MICRO_UNITS = 50_000_000;
const SPIKE_MICRO_UNITS = 1_000_000_000;
const YEAR_2026 = 2026;

describe('budget template', () => {
    it('ignores a one-month spike when building suggested category limits', () => {
        const draft = buildSuggestedBudgetTemplate([
            { categoryId: 11, monthlyAmounts: [HUNDRED_MICRO_UNITS, HUNDRED_MICRO_UNITS, SPIKE_MICRO_UNITS] },
            { categoryId: 12, monthlyAmounts: [FIFTY_MICRO_UNITS, FIFTY_MICRO_UNITS, FIFTY_MICRO_UNITS] }
        ]);

        expect(draft).toEqual({
            overallLimit: 200,
            categoryLimits: [
                { categoryId: 11, limitAmount: 100 },
                { categoryId: 12, limitAmount: 100 }
            ]
        });
    });

    it('resolves generic template categories without treating the default Other category specially', () => {
        const draft = resolveGenericBudgetTemplate(
            [
                { id: 11, isDefault: true },
                { id: 37, isDefault: true }
            ],
            'USD'
        );

        expect(draft).toEqual({
            overallLimit: 300,
            categoryLimits: [{ categoryId: 11, limitAmount: 300 }]
        });
    });
});

describe('budget template suggested resolution', () => {
    it('groups recent entries into monthly category averages inside the budget package', () => {
        const now = new Date(YEAR_2026, 5, 15);
        const config = { minWindowMonths: 2, maxWindowMonths: 2, minEntriesPerMonth: 1, minDistinctCategories: 2 };
        const entries = [
            { amount: HUNDRED_MICRO_UNITS, categoryId: 11, instrumentId: 1, rate: null, operatedAt: new Date(YEAR_2026, 3, 10) },
            { amount: HUNDRED_MICRO_UNITS, categoryId: 11, instrumentId: 1, rate: null, operatedAt: new Date(YEAR_2026, 4, 10) },
            { amount: FIFTY_MICRO_UNITS, categoryId: 12, instrumentId: 2, rate: 2, operatedAt: new Date(YEAR_2026, 3, 12) },
            { amount: FIFTY_MICRO_UNITS, categoryId: 12, instrumentId: 2, rate: 2, operatedAt: new Date(YEAR_2026, 4, 12) }
        ];

        const resolution = buildSuggestedBudgetTemplateResolution(entries, now, 1, config);

        expect(resolution).toEqual({
            draft: {
                overallLimit: 200,
                categoryLimits: [
                    { categoryId: 11, limitAmount: 100 },
                    { categoryId: 12, limitAmount: 100 }
                ]
            },
            isReady: true,
            isAvailable: true,
            stats: { months: 2, transactionsCount: 4, categoriesCount: 2 }
        });
    });

    it('treats an entry at noon on the exact history boundary day as meeting minimum history when now is startOfDay', () => {
        const now = new Date(YEAR_2026, 5, 15, 0, 0, 0);
        const config = { minWindowMonths: 2, maxWindowMonths: 2, minEntriesPerMonth: 1, minDistinctCategories: 2 };
        const boundaryNoonEntries = [
            { amount: HUNDRED_MICRO_UNITS, categoryId: 11, instrumentId: 1, rate: null, operatedAt: new Date(YEAR_2026, 3, 15, 12, 0, 0) },
            { amount: HUNDRED_MICRO_UNITS, categoryId: 11, instrumentId: 1, rate: null, operatedAt: new Date(YEAR_2026, 4, 15, 12, 0, 0) },
            { amount: FIFTY_MICRO_UNITS, categoryId: 12, instrumentId: 1, rate: null, operatedAt: new Date(YEAR_2026, 3, 16, 12, 0, 0) },
            { amount: FIFTY_MICRO_UNITS, categoryId: 12, instrumentId: 1, rate: null, operatedAt: new Date(YEAR_2026, 4, 16, 12, 0, 0) }
        ];
        const tooRecentEntries = [
            { amount: HUNDRED_MICRO_UNITS, categoryId: 11, instrumentId: 1, rate: null, operatedAt: new Date(YEAR_2026, 3, 16, 0, 0, 0) },
            { amount: HUNDRED_MICRO_UNITS, categoryId: 11, instrumentId: 1, rate: null, operatedAt: new Date(YEAR_2026, 4, 16, 0, 0, 0) },
            { amount: FIFTY_MICRO_UNITS, categoryId: 12, instrumentId: 1, rate: null, operatedAt: new Date(YEAR_2026, 3, 17, 0, 0, 0) },
            { amount: FIFTY_MICRO_UNITS, categoryId: 12, instrumentId: 1, rate: null, operatedAt: new Date(YEAR_2026, 4, 17, 0, 0, 0) }
        ];

        expect(buildSuggestedBudgetTemplateResolution(boundaryNoonEntries, now, 1, config).isAvailable).toBe(true);
        expect(buildSuggestedBudgetTemplateResolution(tooRecentEntries, now, 1, config).isAvailable).toBe(false);
    });
});
