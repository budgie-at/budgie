import { addDays } from 'date-fns/addDays';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import { startOfDay } from 'date-fns/startOfDay';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { BudgetPaceStatusEnum } from '../enum/budget-pace-status.enum';

import { computeSafePerDay } from './budget-safe-per-day.util';

import type { BudgetCategoryProjectionInterface } from '../interface/budget-category-projection.interface';
import type { BudgetCommittedSourceInterface } from '../interface/budget-committed-source.interface';
import type { BudgetProjectionDayInterface } from '../interface/budget-projection-day.interface';
import type { BudgetProjectionEntryInterface } from '../interface/budget-projection-entry.interface';
import type { BudgetProjectionInputInterface } from '../interface/budget-projection-input.interface';
import type { BudgetProjectionScopeItemsInterface } from '../interface/budget-projection-scope-items.interface';
import type { BudgetProjectionScopeInterface } from '../interface/budget-projection-scope.interface';
import type { BudgetProjectionTimelineInterface } from '../interface/budget-projection-timeline.interface';
import type { BudgetProjectionInterface } from '../interface/budget-projection.interface';
import type { BudgetUpcomingChargeInterface } from '../interface/budget-upcoming-charge.interface';

const MIN_ELAPSED_DAYS = 3;
const MIN_VARIABLE_ENTRIES = 5;
const DUPLICATE_CADENCE_RATIO = 0.5;
const STATUS_RISK_RANK: Record<BudgetPaceStatusEnum, number> = {
    [BudgetPaceStatusEnum.OVER]: 0,
    [BudgetPaceStatusEnum.AHEAD]: 1,
    [BudgetPaceStatusEnum.ON_TRACK]: 2,
    [BudgetPaceStatusEnum.TOO_EARLY]: 2
};

const sumAmounts = (items: readonly Pick<BudgetProjectionEntryInterface, 'amount'>[]): number =>
    items.reduce((total, item) => total + item.amount, 0);

const toDayIndex = (date: Date, timeline: BudgetProjectionTimelineInterface): number =>
    Math.min(Math.max(differenceInCalendarDays(date, timeline.periodStart) + 1, 1), timeline.totalDays);

const pushToBucket = <K, V>(map: Map<K, V[]>, key: K, value: V): void => {
    const bucket = map.get(key) ?? [];
    bucket.push(value);
    map.set(key, bucket);
};

const toCommittedSourceKey = (source: BudgetCommittedSourceInterface): string => `${source.kind}:${source.id}`;

const indexCommittedEntries = (entries: readonly BudgetProjectionEntryInterface[]) => {
    const entriesBySource = new Map<string, BudgetProjectionEntryInterface[]>();

    for (const entry of entries) {
        if (isDefined(entry.committedSource)) {
            pushToBucket(entriesBySource, toCommittedSourceKey(entry.committedSource), entry);
        }
    }

    return entriesBySource;
};

const isPostedDuplicate = (
    charge: BudgetUpcomingChargeInterface,
    entriesBySource: ReadonlyMap<string, readonly BudgetProjectionEntryInterface[]>
): boolean =>
    entriesBySource
        .get(toCommittedSourceKey(charge.source))
        ?.some(entry => Math.abs(differenceInCalendarDays(charge.date, entry.operatedAt)) < charge.cadenceDays * DUPLICATE_CADENCE_RATIO) ??
    false;

const selectUpcomingCharges = (input: BudgetProjectionInputInterface): BudgetUpcomingChargeInterface[] => {
    const today = startOfDay(input.now);
    const entriesBySource = indexCommittedEntries(input.entries);

    return input.upcomingCharges
        .filter(
            charge =>
                charge.date.getTime() >= today.getTime() &&
                charge.date.getTime() < input.nextPeriodStart.getTime() &&
                !isPostedDuplicate(charge, entriesBySource)
        )
        .sort((first, second) => first.date.getTime() - second.date.getTime());
};

const buildProjectedCumulative = (
    spent: number,
    dailyPace: number,
    charges: readonly BudgetUpcomingChargeInterface[],
    timeline: BudgetProjectionTimelineInterface
): number[] => {
    const chargesByDay = new Map<number, number>();

    for (const charge of charges) {
        const dayIndex = toDayIndex(charge.date, timeline);
        chargesByDay.set(dayIndex, (chargesByDay.get(dayIndex) ?? 0) + charge.amount);
    }

    const cumulative: number[] = [];
    let committedTotal = spent;

    for (let dayIndex = timeline.elapsedDays; dayIndex <= timeline.totalDays; dayIndex += 1) {
        committedTotal += chargesByDay.get(dayIndex) ?? 0;
        cumulative.push(committedTotal + dailyPace * (dayIndex - timeline.elapsedDays));
    }

    return cumulative;
};

const findRunOutAt = (cumulative: readonly number[], limit: number, timeline: BudgetProjectionTimelineInterface): Date | null => {
    const crossingOffset = cumulative.findIndex(value => value > limit);

    return crossingOffset === -1 ? null : addDays(timeline.periodStart, timeline.elapsedDays + crossingOffset - 1);
};

const resolveStatus = (spent: number, limit: number, projectedEnd: number | null): BudgetPaceStatusEnum => {
    if (spent > limit) {
        return BudgetPaceStatusEnum.OVER;
    }

    if (!isDefined(projectedEnd)) {
        return BudgetPaceStatusEnum.TOO_EARLY;
    }

    return projectedEnd > limit ? BudgetPaceStatusEnum.AHEAD : BudgetPaceStatusEnum.ON_TRACK;
};

const resolveDailyPace = (
    entries: readonly BudgetProjectionEntryInterface[],
    timeline: BudgetProjectionTimelineInterface
): number | null => {
    const variableEntries = entries.filter(entry => !isDefined(entry.committedSource));

    if (timeline.elapsedDays < MIN_ELAPSED_DAYS || variableEntries.length < MIN_VARIABLE_ENTRIES) {
        return null;
    }

    return sumAmounts(variableEntries) / timeline.elapsedDays;
};

const computeScope = (
    { entries, charges, reservations }: BudgetProjectionScopeItemsInterface,
    limit: number,
    timeline: BudgetProjectionTimelineInterface
): BudgetProjectionScopeInterface => {
    const spent = sumAmounts(entries);
    const upcoming = sumAmounts(charges);
    const reserved = sumAmounts(reservations);
    const free = limit - spent - upcoming - reserved;
    const dailyPace = resolveDailyPace(entries, timeline);
    const cumulative = isDefined(dailyPace) ? buildProjectedCumulative(spent, dailyPace, charges, timeline) : [];
    const projectedEnd = isDefined(dailyPace) ? (cumulative.at(-1) ?? spent + upcoming) : null;
    const status = resolveStatus(spent, limit, projectedEnd);

    return {
        limit,
        spent,
        upcoming,
        reserved,
        free,
        safePerDay: computeSafePerDay(free, timeline.daysLeft),
        elapsedFraction: timeline.elapsedDays / timeline.totalDays,
        projectedEnd,
        projectedOver: isDefined(projectedEnd) ? projectedEnd - limit : null,
        projectedRatio: isDefined(projectedEnd) && isPositiveNumber(limit) ? projectedEnd / limit : null,
        status,
        runOutAt: status === BudgetPaceStatusEnum.AHEAD ? findRunOutAt(cumulative, limit, timeline) : null
    };
};

const sumByDay = (
    entries: readonly BudgetProjectionEntryInterface[],
    timeline: BudgetProjectionTimelineInterface
): ReadonlyMap<number, number> => {
    const totals = new Map<number, number>();

    for (const entry of entries) {
        const dayIndex = Math.min(toDayIndex(entry.operatedAt, timeline), Math.max(timeline.elapsedDays, 1));
        totals.set(dayIndex, (totals.get(dayIndex) ?? 0) + entry.amount);
    }

    return totals;
};

const buildDays = (
    entries: readonly BudgetProjectionEntryInterface[],
    charges: readonly BudgetUpcomingChargeInterface[],
    timeline: BudgetProjectionTimelineInterface
): BudgetProjectionDayInterface[] => {
    const spentByDay = sumByDay(entries, timeline);
    const variableByDay = sumByDay(
        entries.filter(entry => !isDefined(entry.committedSource)),
        timeline
    );
    const dailyPace = resolveDailyPace(entries, timeline);
    const projected = isDefined(dailyPace) ? buildProjectedCumulative(sumAmounts(entries), dailyPace, charges, timeline) : [];
    let actualTotal = 0;

    return Array.from({ length: timeline.totalDays }, (_, offset) => {
        const dayIndex = offset + 1;
        const isElapsed = dayIndex <= timeline.elapsedDays;
        actualTotal += spentByDay.get(dayIndex) ?? 0;

        return {
            date: addDays(timeline.periodStart, offset),
            actual: isElapsed ? actualTotal : null,
            variableSpent: isElapsed ? (variableByDay.get(dayIndex) ?? 0) : null,
            projected: dayIndex >= timeline.elapsedDays ? (projected[dayIndex - timeline.elapsedDays] ?? null) : null
        };
    });
};

const computeDailyAllowance = (
    { entries, charges, reservations }: BudgetProjectionScopeItemsInterface,
    limit: number,
    timeline: BudgetProjectionTimelineInterface
): number => {
    const postedCommitted = sumAmounts(entries.filter(entry => isDefined(entry.committedSource)));

    return Math.max(limit - postedCommitted - sumAmounts(charges) - sumAmounts(reservations), 0) / timeline.totalDays;
};

const compareByRisk = (first: BudgetProjectionScopeInterface, second: BudgetProjectionScopeInterface): number => {
    const rankDifference = STATUS_RISK_RANK[first.status] - STATUS_RISK_RANK[second.status];

    if (rankDifference !== 0) {
        return rankDifference;
    }

    return isDefined(first.projectedRatio) && isDefined(second.projectedRatio)
        ? second.projectedRatio - first.projectedRatio
        : Number(isDefined(second.projectedRatio)) - Number(isDefined(first.projectedRatio));
};

const buildTimeline = (input: BudgetProjectionInputInterface): BudgetProjectionTimelineInterface => {
    const totalDays = Math.max(differenceInCalendarDays(input.nextPeriodStart, input.periodStart), 1);

    return {
        periodStart: input.periodStart,
        totalDays,
        elapsedDays: Math.min(Math.max(differenceInCalendarDays(input.now, input.periodStart) + 1, 0), totalDays),
        daysLeft: Math.min(Math.max(totalDays - differenceInCalendarDays(input.now, input.periodStart), 0), totalDays)
    };
};

const groupByCategory = <T extends Pick<BudgetProjectionEntryInterface, 'categoryId'>>(
    items: readonly T[],
    limitedCategoryIds: ReadonlySet<number>
) => {
    const byCategory = new Map<number, T[]>();
    const other: T[] = [];

    for (const item of items) {
        if (isDefined(item.categoryId) && limitedCategoryIds.has(item.categoryId)) {
            pushToBucket(byCategory, item.categoryId, item);
        } else {
            other.push(item);
        }
    }

    return { byCategory, other };
};

export const computeBudgetProjection = (input: BudgetProjectionInputInterface): BudgetProjectionInterface => {
    const timeline = buildTimeline(input);
    const upcomingCharges = selectUpcomingCharges(input);
    const limitedCategoryIds = new Set(input.categoryLimits.map(limit => limit.categoryId));
    const groupedEntries = groupByCategory(input.entries, limitedCategoryIds);
    const groupedCharges = groupByCategory(upcomingCharges, limitedCategoryIds);
    const groupedReservations = groupByCategory(input.reservations, limitedCategoryIds);
    const categories: BudgetCategoryProjectionInterface[] = input.categoryLimits.map(limit => ({
        categoryId: limit.categoryId,
        ...computeScope(
            {
                entries: groupedEntries.byCategory.get(limit.categoryId) ?? [],
                charges: groupedCharges.byCategory.get(limit.categoryId) ?? [],
                reservations: groupedReservations.byCategory.get(limit.categoryId) ?? []
            },
            limit.limitAmount,
            timeline
        )
    }));

    const overallItems = { entries: input.entries, charges: upcomingCharges, reservations: input.reservations };

    return {
        totalDays: timeline.totalDays,
        elapsedDays: timeline.elapsedDays,
        daysLeft: timeline.daysLeft,
        overall: computeScope(overallItems, input.overallLimit, timeline),
        categories: categories.sort(compareByRisk),
        other: computeScope(
            { entries: groupedEntries.other, charges: groupedCharges.other, reservations: groupedReservations.other },
            input.otherLimit,
            timeline
        ),
        dailyAllowance: computeDailyAllowance(overallItems, input.overallLimit, timeline),
        days: buildDays(input.entries, upcomingCharges, timeline),
        upcomingCharges,
        reservations: input.reservations
    };
};
