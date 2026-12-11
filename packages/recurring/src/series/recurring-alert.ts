import { RecurringSeriesSourceEnum } from '@budgie/contracts';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import { isSameDay } from 'date-fns/isSameDay';
import { startOfDay } from 'date-fns/startOfDay';

import { isDefined, isEmptyArray } from '@rnw-community/shared';

import { RECURRING_AMOUNT_RATIO } from '../constant/recurring-amount-ratio.constant';
import { RecurringAlertEnum } from '../enum/recurring-alert.enum';

import { cadencePeriodDays, cadenceWindowDays, cycleDateAt } from './recurring-schedule';
import { PRICE_CHANGE_RATIO } from './recurring-series';
import { isSeriesActiveNow } from './recurring-state';

import type { RecurringChargeInterface } from '../interface/recurring-charge.interface';
import type { RecurringLinkedChargeInterface } from '../interface/recurring-linked-charge.interface';
import type { RecurringPriceChangeInterface } from '../interface/recurring-price-change.interface';
import type { RecurringReadModelInterface } from '../interface/recurring-read-model.interface';

const PRICE_CHANGE_ALERT_DAYS = 183;
const PREVIOUS_AMOUNT_COUNT = 3;

export const isCycleCovered = (model: RecurringReadModelInterface, cycleDate: Date): boolean => {
    const windowDays = cadenceWindowDays(model.series);

    return (
        (model.series.source === RecurringSeriesSourceEnum.DETECTED &&
            isEmptyArray(model.links) &&
            Math.abs(differenceInCalendarDays(model.series.lastSeenAt, cycleDate)) <= windowDays) ||
        model.links.some(
            ({ link, charge }) =>
                !link.isExcluded &&
                (isSameDay(link.cycleDate, cycleDate) || Math.abs(differenceInCalendarDays(charge.operatedAt, cycleDate)) <= windowDays)
        )
    );
};

const findLatestPastCycle = (model: RecurringReadModelInterface, now: Date): Date | null => {
    const today = startOfDay(now);
    const windowDays = cadenceWindowDays(model.series);
    let cycle = Math.floor(differenceInCalendarDays(today, model.series.anchorDate) / cadencePeriodDays(model.series)) + 1;

    while (cycle >= 0) {
        const cycleDate = cycleDateAt(model.series, cycle);

        if (differenceInCalendarDays(today, cycleDate) > windowDays) {
            return isDefined(model.series.endsAt) && differenceInCalendarDays(cycleDate, model.series.endsAt) > 0 ? null : cycleDate;
        }
        cycle -= 1;
    }

    return null;
};

const isStableAmount = (links: readonly RecurringLinkedChargeInterface[]): boolean => {
    const amounts = links.map(({ charge }) => charge.defaultAmount);

    return Math.max(...amounts) <= Math.min(...amounts) * RECURRING_AMOUNT_RATIO;
};

export const sortIncludedLinks = (model: RecurringReadModelInterface): readonly RecurringLinkedChargeInterface[] =>
    model.links
        .filter(({ link }) => !link.isExcluded)
        .sort((first, second) => first.charge.operatedAt.getTime() - second.charge.operatedAt.getTime());

export const findPriceChange = (
    model: RecurringReadModelInterface,
    now: Date,
    sortedLinks: readonly RecurringLinkedChargeInterface[] = sortIncludedLinks(model)
): RecurringChargeInterface | null => {
    const changeIndex = sortedLinks.findLastIndex(
        (item, index) =>
            index > 0 &&
            Math.abs(item.charge.defaultAmount - sortedLinks[index - 1].charge.defaultAmount) >
                sortedLinks[index - 1].charge.defaultAmount * PRICE_CHANGE_RATIO &&
            isStableAmount(sortedLinks.slice(index)) &&
            isStableAmount(sortedLinks.slice(Math.max(0, index - PREVIOUS_AMOUNT_COUNT), index))
    );
    const change = sortedLinks[changeIndex]?.charge;

    return isDefined(change) && differenceInCalendarDays(now, change.operatedAt) <= PRICE_CHANGE_ALERT_DAYS ? change : null;
};

export const hasPriceChange = (
    model: RecurringReadModelInterface,
    now: Date,
    sortedLinks: readonly RecurringLinkedChargeInterface[] = sortIncludedLinks(model)
): boolean => {
    const latest = sortedLinks.at(-1);
    const expected = model.series.defaultAmount;
    const isDrift =
        model.series.source === RecurringSeriesSourceEnum.MANUAL &&
        isDefined(latest) &&
        Math.abs(latest.charge.defaultAmount - expected) > expected * PRICE_CHANGE_RATIO;

    return isDrift || isDefined(findPriceChange(model, now, sortedLinks));
};

const isEnding = (model: RecurringReadModelInterface, now: Date): boolean =>
    isDefined(model.series.endsAt) &&
    differenceInCalendarDays(model.series.endsAt, startOfDay(now)) >= 0 &&
    differenceInCalendarDays(model.series.endsAt, startOfDay(now)) <= Math.ceil(cadencePeriodDays(model.series));

export const findOverdueCycle = (model: RecurringReadModelInterface, now: Date): Date | null => {
    const latestPastCycle = isSeriesActiveNow(model.series, now) ? findLatestPastCycle(model, now) : null;

    return isDefined(latestPastCycle) && !isCycleCovered(model, latestPastCycle) ? latestPastCycle : null;
};

export const resolveRecurringAlert = (
    model: RecurringReadModelInterface,
    now: Date,
    sortedLinks: readonly RecurringLinkedChargeInterface[] = sortIncludedLinks(model)
): RecurringAlertEnum | null => {
    if (!isSeriesActiveNow(model.series, now)) {
        return null;
    }
    if (isDefined(findOverdueCycle(model, now))) {
        return RecurringAlertEnum.OVERDUE;
    }
    if (hasPriceChange(model, now, sortedLinks)) {
        return RecurringAlertEnum.PRICE_CHANGE;
    }

    return isEnding(model, now) ? RecurringAlertEnum.ENDING : null;
};

export const resolveRecurringPriceChange = (
    model: RecurringReadModelInterface,
    now: Date,
    sortedLinks: readonly RecurringLinkedChargeInterface[] = sortIncludedLinks(model)
): RecurringPriceChangeInterface | null => {
    const change = findPriceChange(model, now, sortedLinks);
    const previous = isDefined(change)
        ? sortedLinks.at(sortedLinks.findIndex(({ charge }) => charge.transactionId === change.transactionId) - 1)
        : null;
    const latest = sortedLinks.at(-1);

    if (isDefined(change) && isDefined(previous)) {
        return {
            fromAmount: Math.round(previous.charge.defaultAmount),
            toAmount: Math.round(change.defaultAmount),
            changedAt: change.operatedAt
        };
    }

    return hasPriceChange(model, now, sortedLinks) && isDefined(latest)
        ? { fromAmount: model.series.defaultAmount, toAmount: Math.round(latest.charge.defaultAmount), changedAt: latest.charge.operatedAt }
        : null;
};
