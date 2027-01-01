import { BudgetKindEnum, BudgetLimitSourceEnum, BudgetPeriodEnum, BudgetRolloverModeEnum, HOUSEHOLD_SYNC_ZONE } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { BudgetSinkingFundRepository } from '../src/fund/repository/budget-sinking-fund.repository';
import { BudgetFundSpendService } from '../src/fund/service/budget-fund-spend.service';
import { BudgetPeriodSnapshotRepository } from '../src/history/repository/budget-period-snapshot.repository';
import { BudgetPeriodCloseService } from '../src/history/service/budget-period-close.service';
import { BudgetCategoryLimitRepository } from '../src/query/repository/budget-category-limit.repository';
import { BudgetRepository } from '../src/query/repository/budget.repository';
import { BudgetLimitChangeRepository } from '../src/tuning/repository/budget-limit-change.repository';

import { noopDbLayer } from './fixture/noop-db-layer';

import type { BudgetEntityInterface } from '@budgie/contracts';

const makeBudget = (): BudgetEntityInterface => ({
    id: 1,
    name: 'Main',
    kind: BudgetKindEnum.MAIN,
    instrumentId: 1,
    period: BudgetPeriodEnum.MONTHLY,
    periodStartDay: 1,
    useLastDayOfMonth: false,
    periodAnchorDate: null,
    overallLimit: 1000,
    otherLimit: 0,
    otherLimitUserEditedAt: null,
    limitSource: BudgetLimitSourceEnum.FIXED,
    isAutoTuneEnabled: false,
    otherRolloverMode: BudgetRolloverModeEnum.NONE,
    tagId: null,
    startsAt: null,
    endsAt: null,
    syncZone: HOUSEHOLD_SYNC_ZONE,
    createdAt: new Date(2025, 0, 1),
    updatedAt: new Date(2025, 0, 1),
    deletedAt: null,
    syncId: 'budget-1'
});

const makeSnapshot = (periodStart: Date) => ({
    id: 1,
    budgetId: 1,
    periodStart,
    periodEnd: new Date(2026, 2, 1),
    overallLimit: 1000,
    overallSpent: 0,
    otherLimit: 0,
    otherSpent: 0,
    otherCarriedIn: 0,
    otherFundCovered: 0,
    otherRolloverMode: BudgetRolloverModeEnum.NONE,
    isReconstructed: false,
    recapSeenAt: null,
    categories: [],
    createdAt: new Date(2026, 2, 1),
    updatedAt: new Date(2026, 2, 1),
    deletedAt: null
});

const makeServiceLayer = (latestSnapshotRef: { current: ReturnType<typeof makeSnapshot> | null }) => {
    const counters = { findEarliestOperatedAt: 0 };

    const serviceLayer = Layer.effect(BudgetPeriodCloseService, BudgetPeriodCloseService.make).pipe(
        Layer.provideMerge(noopDbLayer),
        Layer.provide([
            Layer.mock(BudgetRepository)({
                findMain: Effect.succeed(makeBudget()),
                findEarliestOperatedAt: Effect.sync(() => {
                    counters.findEarliestOperatedAt += 1;

                    return null;
                }),
                findBudgetSpentEntries: () => Effect.succeed([])
            }),
            Layer.mock(BudgetCategoryLimitRepository)({ getByBudget: () => Effect.succeed([]) }),
            Layer.mock(BudgetPeriodSnapshotRepository)({
                findRecent: () => Effect.sync(() => (latestSnapshotRef.current === null ? [] : [latestSnapshotRef.current]))
            }),
            Layer.mock(BudgetLimitChangeRepository)({ findSince: () => Effect.succeed([]) }),
            Layer.mock(BudgetFundSpendService)({
                findSpentEntries: () => Effect.succeed([]),
                findSpentWithDraws: () => Effect.succeed({ entries: [], draws: [], unvaluedCategoryIds: [] })
            }),
            Layer.mock(BudgetSinkingFundRepository)({ getByBudget: () => Effect.succeed([]) })
        ])
    );

    return { counters, serviceLayer };
};

describe('BudgetPeriodCloseService.closeDuePeriods', () => {
    it.effect('skips findEarliestOperatedAt when a latest snapshot already exists and queries it only when no snapshot exists', () => {
        const latestSnapshotRef: { current: ReturnType<typeof makeSnapshot> | null } = {
            current: makeSnapshot(new Date(2026, 1, 1))
        };
        const { counters, serviceLayer } = makeServiceLayer(latestSnapshotRef);

        return Effect.gen(function* () {
            const service = yield* BudgetPeriodCloseService;
            const now = new Date(2026, 2, 15);

            yield* service.closeDuePeriods(now);
            expect(counters.findEarliestOperatedAt).toBe(0);

            latestSnapshotRef.current = null;
            yield* service.closeDuePeriods(now);
            expect(counters.findEarliestOperatedAt).toBe(1);
        }).pipe(Effect.provide(serviceLayer));
    });
});
