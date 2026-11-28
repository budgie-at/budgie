import { WidgetSnapshotBuilderService } from '@app/widget/service/widget-snapshot-builder.service';
import { AccountTypeEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import {
    FINANCE_NOW,
    freezeDateClock,
    seed,
    seedEuroHryvniaAccounts,
    seedFinanceSnapshotFixture,
    seedRunwayHistory,
    spend,
    TestLayer
} from '../../harness';

import type { WidgetSnapshotInterface } from '@app/widget/interface/widget-snapshot.interface';

const WidgetTestLayer = Layer.merge(WidgetSnapshotBuilderService.layer, TestLayer);

const toReadableEntry = (entry: NonNullable<WidgetSnapshotInterface['budget']>[number] | undefined) =>
    !isDefined(entry) ? null : { date: entry.date.toLocaleDateString('en-CA'), ...entry.budget };

const toReadableBudget = ({ budget }: WidgetSnapshotInterface) => ({
    entryCount: budget?.length ?? 0,
    first: toReadableEntry(budget?.at(0)),
    last: toReadableEntry(budget?.at(-1))
});

describe('Widget snapshot output', () => {
    freezeDateClock(FINANCE_NOW);

    it.effect('builds net worth, account type totals and the budget timeline', () =>
        Effect.gen(function* () {
            const builder = yield* WidgetSnapshotBuilderService;
            yield* seedFinanceSnapshotFixture();

            const snapshot = yield* builder.buildSnapshot(false);

            expect(snapshot.strings).toMatchInlineSnapshot(`
              {
                "categoriesTitle": "Category limits",
                "empty": "Open Budgie to see your finances",
                "emptyBudgetAction": "Set budget",
                "emptyBudgetSubtitle": "Set a limit and get a daily allowance",
                "emptyBudgetTitle": "Know what’s safe to spend",
                "expense": "Expense",
                "income": "Income",
                "limit": "Limit",
                "netWorthTitle": "Net worth",
                "scan": "Scan",
                "thisMonth": "This month",
                "today": "Today",
                "transfer": "Transfer",
              }
            `);
            expect(snapshot.netWorth).toMatchInlineSnapshot(`
              {
                "accountTypes": [
                  {
                    "formattedTotal": "€5,570.00",
                    "label": "Bank",
                  },
                ],
                "deltaColor": "green",
                "formattedDelta": "+€2,830.00",
                "formattedTotal": "€5,570.00",
                "runway": {
                  "isPositive": true,
                  "label": "",
                },
              }
            `);
            expect(toReadableBudget(snapshot)).toMatchInlineSnapshot(`
              {
                "entryCount": 16,
                "first": {
                  "accessibilityDetail": "Jun 1 – Jun 30. Food 33%",
                  "accessibilitySummary": "On track. €830 left of €1,000. €12.00 reserved for bills, €51.12 a day, 16 days left.",
                  "caption": "left of €1,000",
                  "categories": [
                    {
                      "formattedProgress": "33%",
                      "limitRatio": null,
                      "ratio": 0.325,
                      "title": "Food",
                      "tone": "positive",
                    },
                  ],
                  "date": "2026-06-15",
                  "elapsedRatio": 0.5,
                  "formattedAmount": "€830",
                  "formattedDaysLeft": "16 days left",
                  "formattedHiddenCategories": "",
                  "formattedPerDay": "€51.12 a day",
                  "formattedPeriod": "Jun 1 – Jun 30",
                  "formattedReserved": "€12.00 reserved for bills",
                  "formattedSpent": "€170 spent",
                  "isMasked": false,
                  "isOverLimit": false,
                  "limitRatio": null,
                  "reservedRatio": 0.012,
                  "spentRatio": 0.17,
                  "stats": [
                    {
                      "isNoteNegative": false,
                      "label": "Average spend",
                      "note": null,
                      "value": "€11.33 a day",
                    },
                  ],
                  "statusLabel": "On track",
                  "tone": "positive",
                },
                "last": {
                  "accessibilityDetail": "Jun 1 – Jun 30. Food 33%",
                  "accessibilitySummary": "On track. €830 left of €1,000. €12.00 reserved for bills, €818 a day, 1 day left.",
                  "caption": "left of €1,000",
                  "categories": [
                    {
                      "formattedProgress": "33%",
                      "limitRatio": null,
                      "ratio": 0.325,
                      "title": "Food",
                      "tone": "positive",
                    },
                  ],
                  "date": "2026-06-30",
                  "elapsedRatio": 1,
                  "formattedAmount": "€830",
                  "formattedDaysLeft": "1 day left",
                  "formattedHiddenCategories": "",
                  "formattedPerDay": "€818 a day",
                  "formattedPeriod": "Jun 1 – Jun 30",
                  "formattedReserved": "€12.00 reserved for bills",
                  "formattedSpent": "€170 spent",
                  "isMasked": false,
                  "isOverLimit": false,
                  "limitRatio": null,
                  "reservedRatio": 0.012,
                  "spentRatio": 0.17,
                  "stats": [
                    {
                      "isNoteNegative": false,
                      "label": "Average spend",
                      "note": null,
                      "value": "€5.67 a day",
                    },
                  ],
                  "statusLabel": "On track",
                  "tone": "positive",
                },
              }
            `);
        }).pipe(Effect.provide(WidgetTestLayer))
    );

    it.effect('masks every amount when the widget is locked', () =>
        Effect.gen(function* () {
            const builder = yield* WidgetSnapshotBuilderService;
            yield* seedFinanceSnapshotFixture();

            const snapshot = yield* builder.buildSnapshot(true);

            expect(snapshot.netWorth).toMatchInlineSnapshot(`
              {
                "accountTypes": [
                  {
                    "formattedTotal": "•••",
                    "label": "Bank",
                  },
                ],
                "deltaColor": "green",
                "formattedDelta": "•••",
                "formattedTotal": "•••",
                "runway": {
                  "isPositive": true,
                  "label": "",
                },
              }
            `);
            expect(toReadableBudget(snapshot)).toMatchInlineSnapshot(`
              {
                "entryCount": 16,
                "first": {
                  "accessibilityDetail": "Jun 1 – Jun 30",
                  "accessibilitySummary": "Budget locked, 16 days left. Unlock to view.",
                  "caption": "Unlock to view",
                  "categories": [],
                  "date": "2026-06-15",
                  "elapsedRatio": 0.5,
                  "formattedAmount": "•••",
                  "formattedDaysLeft": "16 days left",
                  "formattedHiddenCategories": "+1 more",
                  "formattedPerDay": "••• a day",
                  "formattedPeriod": "Jun 1 – Jun 30",
                  "formattedReserved": "",
                  "formattedSpent": "••• spent",
                  "isMasked": true,
                  "isOverLimit": false,
                  "limitRatio": null,
                  "reservedRatio": 0,
                  "spentRatio": 0,
                  "stats": [
                    {
                      "isNoteNegative": false,
                      "label": "Average spend",
                      "note": null,
                      "value": "••• a day",
                    },
                  ],
                  "statusLabel": "Budget",
                  "tone": "positive",
                },
                "last": {
                  "accessibilityDetail": "Jun 1 – Jun 30",
                  "accessibilitySummary": "Budget locked, 1 day left. Unlock to view.",
                  "caption": "Unlock to view",
                  "categories": [],
                  "date": "2026-06-30",
                  "elapsedRatio": 1,
                  "formattedAmount": "•••",
                  "formattedDaysLeft": "1 day left",
                  "formattedHiddenCategories": "+1 more",
                  "formattedPerDay": "••• a day",
                  "formattedPeriod": "Jun 1 – Jun 30",
                  "formattedReserved": "",
                  "formattedSpent": "••• spent",
                  "isMasked": true,
                  "isOverLimit": false,
                  "limitRatio": null,
                  "reservedRatio": 0,
                  "spentRatio": 0,
                  "stats": [
                    {
                      "isNoteNegative": false,
                      "label": "Average spend",
                      "note": null,
                      "value": "••• a day",
                    },
                  ],
                  "statusLabel": "Budget",
                  "tone": "positive",
                },
              }
            `);
        }).pipe(Effect.provide(WidgetTestLayer))
    );

    it.effect('has neither net worth nor budget on an empty database', () =>
        Effect.gen(function* () {
            const builder = yield* WidgetSnapshotBuilderService;

            const snapshot = yield* builder.buildSnapshot(false);

            expect({ netWorth: snapshot.netWorth, budget: snapshot.budget }).toMatchInlineSnapshot(`
              {
                "budget": null,
                "netWorth": null,
              }
            `);
        }).pipe(Effect.provide(WidgetTestLayer))
    );
});

describe('Widget snapshot runway on the real clock', () => {
    it.effect('builds a runway label once enough history exists', () =>
        Effect.gen(function* () {
            const builder = yield* WidgetSnapshotBuilderService;
            const { euroAccount } = yield* seedEuroHryvniaAccounts();

            yield* seedRunwayHistory(euroAccount.id);

            const snapshot = yield* builder.buildSnapshot(false);

            expect(snapshot.netWorth?.runway).toMatchInlineSnapshot(`
              {
                "isPositive": true,
                "label": "+€1,000 / mo",
              }
            `);
        }).pipe(Effect.provide(WidgetTestLayer))
    );

    it.effect('falls back to an empty runway below the minimum months', () =>
        Effect.gen(function* () {
            const builder = yield* WidgetSnapshotBuilderService;
            const { euroAccount } = yield* seedEuroHryvniaAccounts();
            const now = yield* DateTime.nowAsDate;

            yield* spend(euroAccount.id, 10, 'Coffee', now);
            yield* seed.account({ title: 'Savings', type: AccountTypeEnum.SAVINGS });

            const snapshot = yield* builder.buildSnapshot(false);

            expect(snapshot.netWorth?.runway).toMatchInlineSnapshot(`
              {
                "isPositive": true,
                "label": "",
              }
            `);
        }).pipe(Effect.provide(WidgetTestLayer))
    );
});
