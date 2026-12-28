import { RecurringSeriesSourceEnum, RecurringSeriesUserStateEnum } from '@budgie/contracts';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import { isSameDay } from 'date-fns/isSameDay';
import { startOfDay } from 'date-fns/startOfDay';

import { isDefined, isEmptyArray, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { RECURRING_AMOUNT_RATIO } from '../constant/recurring-amount-ratio.constant';
import { matchesRecurringTitle } from '../utils/matches-recurring-title.util';
import { normalizeRecurringDescription } from '../utils/normalize-recurring-description.util';

import { cadenceWindowDays, nearestCycleDate } from './recurring-schedule';
import { description, identity } from './recurring-series';

import type { RecurringChargeInterface } from '../interface/recurring-charge.interface';
import type { RecurringMatchSeriesInterface } from '../interface/recurring-match-series.interface';
import type { RecurringMatchInterface } from '../interface/recurring-match.interface';

const IDENTITY_SEGMENTS = 3;
const MANUAL_AMOUNT_RATIO = 2;

export const merchantIdentityOf = (merchantKey: string): string => merchantKey.split('|').slice(0, IDENTITY_SEGMENTS).join('|');

const appendTo = <Key, Value>(map: Map<Key, Value[]>, key: Key, value: Value): void => {
    const values = map.get(key);

    if (isDefined(values)) {
        values.push(value);
    } else {
        map.set(key, [value]);
    }
};

const indexSeries = (entries: readonly RecurringMatchSeriesInterface[], merchantKeys: ReadonlyMap<number, string>) => {
    const byIdentity = new Map<string, number[]>();
    const byCategory = new Map<number, RecurringMatchSeriesInterface[]>();
    const keyless: { readonly position: number; readonly title: string }[] = [];

    for (const [position, entry] of entries.entries()) {
        const merchantKey = merchantKeys.get(entry.series.id);

        if (isDefined(entry.series.categoryId) && !Number.isNaN(entry.series.categoryId)) {
            appendTo(byCategory, entry.series.categoryId, entry);
        }
        if (isNotEmptyString(merchantKey)) {
            const merchantIdentity = merchantIdentityOf(merchantKey);

            appendTo(byIdentity, merchantIdentity, position);
            for (const linkedIdentity of entry.linkedIdentities) {
                if (linkedIdentity !== merchantIdentity) {
                    appendTo(byIdentity, linkedIdentity, position);
                }
            }
        } else {
            keyless.push({ position, title: normalizeRecurringDescription(entry.series.title) });
        }
    }

    return { entries, byIdentity, byCategory, keyless };
};

const findPayeeSeries = (
    charge: RecurringChargeInterface,
    chargeIdentity: string,
    { entries, byIdentity, byCategory, keyless }: ReturnType<typeof indexSeries>
): readonly RecurringMatchSeriesInterface[] => {
    if (!isNotEmptyString(chargeIdentity)) {
        return isDefined(charge.categoryId) ? (byCategory.get(charge.categoryId) ?? []) : [];
    }
    const positions = [...(byIdentity.get(chargeIdentity) ?? [])];

    if (isNotEmptyArray(keyless)) {
        const chargeTitle = normalizeRecurringDescription(description(charge));

        for (const { position, title } of keyless) {
            if (matchesRecurringTitle(title, chargeTitle)) {
                positions.push(position);
            }
        }
        positions.sort((first, second) => first - second);
    }

    return positions.map(position => entries[position]);
};

const rankCandidates = (charge: RecurringChargeInterface, chargeIdentity: string, index: ReturnType<typeof indexSeries>) => {
    const operatedDay = startOfDay(charge.operatedAt);
    const payeeSeries = findPayeeSeries(charge, chargeIdentity, index).filter(
        entry =>
            entry.series.kind === charge.kind &&
            !entry.excludedTransactionIds.has(charge.transactionId) &&
            (!isDefined(entry.series.accountId) || entry.series.accountId === charge.accountId)
    );

    return payeeSeries
        .filter(
            entry =>
                (entry.series.source === RecurringSeriesSourceEnum.DETECTED && entry.isVariable === true) ||
                Math.max(entry.series.defaultAmount, charge.defaultAmount) <=
                    Math.min(entry.series.defaultAmount, charge.defaultAmount) *
                        (payeeSeries.length === 1 || entry.series.source === RecurringSeriesSourceEnum.MANUAL
                            ? MANUAL_AMOUNT_RATIO
                            : RECURRING_AMOUNT_RATIO)
        )
        .map(entry => ({ entry, cycle: nearestCycleDate(entry.series, operatedDay) }))
        .filter(
            ({ entry, cycle }) =>
                cycle.deviationDays <= cadenceWindowDays(entry.series) &&
                (!isDefined(entry.series.endsAt) || differenceInCalendarDays(cycle.cycleDate, entry.series.endsAt) <= 0)
        )
        .map(candidate => ({ ...candidate, gap: Math.abs(candidate.entry.series.defaultAmount - charge.defaultAmount) }))
        .sort((first, second) => first.gap - second.gap);
};

const isInterchangeable = (first: RecurringChargeInterface, second: RecurringChargeInterface): boolean =>
    isSameDay(first.operatedAt, second.operatedAt) && first.nativeAmount === second.nativeAmount && first.accountId === second.accountId;

export const matchRecurringTransactions = (
    charges: readonly RecurringChargeInterface[],
    entries: readonly RecurringMatchSeriesInterface[]
): RecurringMatchInterface[] => {
    if (isEmptyArray(charges)) {
        return [];
    }
    const merchantKeys = new Map(entries.map(entry => [entry.series.id, entry.series.merchantKey]));
    const occupied = new Map(entries.map(entry => [entry.series.id, entry.occupiedCycles]));
    const index = indexSeries(entries, merchantKeys);
    const groups = new Map<string, { charge: RecurringChargeInterface; seriesId: number; cycleDate: Date; gap: number }[]>();

    for (const charge of charges) {
        const ranked = rankCandidates(charge, identity(charge), index);
        const best = ranked.at(0);
        const runnerUp = ranked.at(1);

        if (isDefined(best) && best.gap !== runnerUp?.gap && best.entry.series.userState !== RecurringSeriesUserStateEnum.DISMISSED) {
            const seriesId = best.entry.series.id;
            const groupKey = `${seriesId}:${best.cycle.cycleDate.getTime()}`;

            if (occupied.get(seriesId)?.has(best.cycle.cycleDate.getTime()) !== true) {
                appendTo(groups, groupKey, { charge, seriesId, cycleDate: best.cycle.cycleDate, gap: best.gap });
            }
        }
    }

    return [...groups.values()]
        .flatMap(group => {
            const closestGap = Math.min(...group.map(item => item.gap));
            const tied = group
                .filter(item => item.gap === closestGap)
                .sort((first, second) => first.charge.transactionId - second.charge.transactionId);
            const [closest] = tied;

            return tied.every(item => isInterchangeable(item.charge, closest.charge)) ? [closest] : [];
        })
        .sort((first, second) => first.charge.operatedAt.getTime() - second.charge.operatedAt.getTime())
        .map(({ charge, seriesId, cycleDate }) => {
            const chargeIdentity = identity(charge);
            const needsMerchantKey = !isNotEmptyString(merchantKeys.get(seriesId)) && isNotEmptyString(chargeIdentity);

            if (needsMerchantKey) {
                merchantKeys.set(seriesId, chargeIdentity);
            }

            return { seriesId, transactionId: charge.transactionId, cycleDate, merchantKey: needsMerchantKey ? chargeIdentity : null };
        });
};
