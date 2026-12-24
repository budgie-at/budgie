import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import { startOfDay } from 'date-fns/startOfDay';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { normalizeRecurringDescription } from '../utils/normalize-recurring-description.util';

import { nearestCycle } from './recurring-schedule';
import { legacyLabel } from './recurring-series';

import type { RecurringChargeInterface } from '../interface/recurring-charge.interface';
import type { RecurringSeriesInterface } from '../interface/recurring-series.interface';
import type { RecurringSeriesEntityInterface } from '@budgie/contracts';

const LEGACY_PROCESSOR_PREFIX_PATTERN = /^(?:PAYPAL|PP|SQ|SQU|GOOGLE|SUMUP|ZETTLE|IZ)\s+/u;
const IBAN_SEGMENT_PATTERN = /^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/u;

const isQualifiedIdentity = (key: string): boolean => {
    const segments = key.split('|');

    return segments.length >= 4 && (/^\d+$/u.test(segments[2]) || /^\d+$/u.test(segments[3]));
};

const isNumericSegment = (segment: string | undefined): boolean => /^\d*$/u.test(segment ?? '');

const storedKeyVariants = (key: string): string[] => {
    const segments = key.split('|');
    const counterpartyIndex = segments.length >= 4 && isNumericSegment(segments[2]) ? 3 : 2;
    const counterparty = segments[counterpartyIndex];
    if (!isDefined(counterparty) || IBAN_SEGMENT_PATTERN.test(counterparty)) {
        return [key];
    }
    const normalized = normalizeRecurringDescription(counterparty);
    const unprefixed = normalized.replace(LEGACY_PROCESSOR_PREFIX_PATTERN, '');

    return [...new Set([normalized, unprefixed].filter(isNotEmptyString))].map(variant =>
        segments.map((segment, index) => (index === counterpartyIndex ? variant : segment)).join('|')
    );
};

const pushToGroupMap = <K, V>(map: Map<K, V[]>, key: K, value: V): void => {
    const existing = map.get(key);
    if (isDefined(existing)) {
        existing.push(value);
    } else {
        map.set(key, [value]);
    }
};

const indexHistoricalCharges = (charges: readonly RecurringChargeInterface[]) => {
    const history = new Map<string, (readonly [number, number])[]>();
    for (const charge of charges) {
        const indexedCharge = [charge.transactionId, startOfDay(charge.operatedAt).getTime()] as const;
        for (const label of new Set([
            legacyLabel(charge),
            normalizeRecurringDescription(isNotEmptyString(charge.title) ? charge.title : charge.comment)
        ])) {
            pushToGroupMap(history, `${charge.kind}|${label}`, indexedCharge);
        }
    }

    return history;
};

const matchesHistoricalCadence = (
    series: RecurringSeriesInterface,
    row: RecurringSeriesEntityInterface,
    charges: readonly (readonly [number, number])[]
): boolean => {
    if (!isDefined(series.periodMonths) || isQualifiedIdentity(row.merchantKey)) {
        return false;
    }
    const events = series.events.filter(event => differenceInCalendarDays(new Date(event.timestamp), row.lastSeenAt) <= 0);
    const savedDay = startOfDay(row.lastSeenAt).getTime();
    const history = charges.filter(([, day]) => day <= savedDay);
    const eventIds = new Set(events.map(event => event.transactionId));
    if (
        events.length < (series.periodMonths === 12 ? 2 : 3) ||
        history.length !== events.length ||
        !history.every(([transactionId]) => eventIds.has(transactionId)) ||
        differenceInCalendarDays(new Date(events[events.length - 1].timestamp), row.lastSeenAt) !== 0
    ) {
        return false;
    }
    const gaps = events
        .slice(1)
        .map((event, index) => differenceInCalendarDays(new Date(event.timestamp), new Date(events[index].timestamp)))
        .sort((first, second) => first - second);
    const middle = Math.floor(gaps.length / 2);

    return (
        row.periodDays === Math.round(gaps.length % 2 === 1 ? gaps[middle] : (gaps[middle - 1] + gaps[middle]) / 2) &&
        events.slice(1).every((event, index) => {
            const cycle = nearestCycle(new Date(event.timestamp), new Date(events[index].timestamp), series);

            return cycle.cycle === 1 && cycle.deviation <= series.windowDays;
        })
    );
};

const createCycleMatcher = (charges: readonly RecurringChargeInterface[]) => {
    let historicalIndex: ReturnType<typeof indexHistoricalCharges> | undefined;
    const matchingHistory = new Map<RecurringSeriesInterface, (readonly [number, number])[]>();
    const cycleMatches = new Map<RecurringSeriesInterface, Map<number, boolean>>();
    const getHistory = (series: RecurringSeriesInterface) => {
        let history = matchingHistory.get(series);
        if (!isDefined(history)) {
            historicalIndex ??= indexHistoricalCharges(charges);
            history = [...new Set(series.labels.flatMap(label => historicalIndex?.get(`${series.kind}|${label}`) ?? []))];
            matchingHistory.set(series, history);
        }

        return history;
    };

    return (series: RecurringSeriesInterface, row: RecurringSeriesEntityInterface): boolean => {
        const matches = cycleMatches.get(series) ?? new Map<number, boolean>();
        const cached = matches.get(row.id);
        if (isDefined(cached)) {
            return cached;
        }
        const result =
            row.kind === series.kind &&
            (row.periodDays === Math.round(series.periodDays) ||
                (!isQualifiedIdentity(row.merchantKey) &&
                    isDefined(series.periodMonths) &&
                    matchesHistoricalCadence(series, row, getHistory(series)))) &&
            nearestCycle(new Date(series.anchorTimestamp), row.lastSeenAt, series).deviation <= series.windowDays;
        matches.set(row.id, result);
        cycleMatches.set(series, matches);

        return result;
    };
};

const canonicalFamily = (key: string): string => {
    const segments = key.split('|');

    return /^\d*$/u.test(segments[2] ?? '') && segments.length >= 4
        ? [segments[0], segments[1], segments[3]].join('|')
        : segments.slice(0, 3).join('|');
};

const amountGap = (series: RecurringSeriesInterface, row: RecurringSeriesEntityInterface): number =>
    Math.abs(row.amount - series.nativeAmount);

const buildExactRows = (detected: readonly RecurringSeriesInterface[], rows: readonly RecurringSeriesEntityInterface[]) => {
    const exactRowByKey = new Map<string, RecurringSeriesEntityInterface>();
    for (const item of rows) {
        const key = `${item.kind}|${item.merchantKey}|${item.periodDays}`;
        exactRowByKey.set(key, exactRowByKey.get(key) ?? item);
    }

    return detected.map(series => exactRowByKey.get(`${series.kind}|${series.merchantKey}|${Math.round(series.periodDays)}`) ?? null);
};

const buildCompetitionByRow = (
    detected: readonly RecurringSeriesInterface[],
    qualifiedCandidates: readonly (readonly RecurringSeriesEntityInterface[])[]
) => {
    const competitionByRow = new Map<RecurringSeriesEntityInterface, { readonly minGap: number; readonly count: number }>();
    for (const [candidateIndex, candidates] of qualifiedCandidates.entries()) {
        for (const candidate of candidates) {
            const gap = amountGap(detected[candidateIndex], candidate);
            const existing = competitionByRow.get(candidate);
            const nextCount = gap === existing?.minGap ? existing.count + 1 : 1;
            if (!isDefined(existing) || gap <= existing.minGap) {
                competitionByRow.set(candidate, { minGap: gap, count: nextCount });
            }
        }
    }

    return competitionByRow;
};

const resolveQualifiedRows = (
    detected: readonly RecurringSeriesInterface[],
    rows: readonly RecurringSeriesEntityInterface[],
    exactRows: readonly (RecurringSeriesEntityInterface | null)[],
    matchesCycle: (series: RecurringSeriesInterface, row: RecurringSeriesEntityInterface) => boolean
): (RecurringSeriesEntityInterface | null)[] => {
    const claimedExactIds = new Set(exactRows.filter(isDefined).map(item => item.id));
    const rowsByFamily = new Map<string, RecurringSeriesEntityInterface[]>();
    for (const item of rows.filter(row => !claimedExactIds.has(row.id) && isQualifiedIdentity(row.merchantKey))) {
        pushToGroupMap(rowsByFamily, canonicalFamily(item.merchantKey), item);
    }
    const qualifiedCandidates = detected.map((series, index) => {
        if (isDefined(exactRows[index])) {
            return [];
        }
        const matched = (rowsByFamily.get(canonicalFamily(series.merchantKey)) ?? []).filter(item => matchesCycle(series, item));

        return [...new Map(matched.map(item => [item.id, item] as const)).values()].sort(
            (first, second) => amountGap(series, first) - amountGap(series, second)
        );
    });
    const competitionByRow = buildCompetitionByRow(detected, qualifiedCandidates);

    return qualifiedCandidates.map(([best, runnerUp], index) => {
        if (!isDefined(best)) {
            return null;
        }
        const bestGap = amountGap(detected[index], best);
        const competition = competitionByRow.get(best);

        return (isDefined(runnerUp) && amountGap(detected[index], runnerUp) === bestGap) ||
            !isDefined(competition) ||
            competition.minGap < bestGap ||
            competition.count > 1
            ? null
            : best;
    });
};

const buildDetectedUnbandedIndex = (detected: readonly RecurringSeriesInterface[]) => {
    const detectedByKindFamily = new Map<string, number[]>();
    const detectedByKindLabel = new Map<string, number[]>();
    for (const [index, series] of detected.entries()) {
        pushToGroupMap(detectedByKindFamily, `${series.kind}|${canonicalFamily(series.merchantKey)}`, index);
        for (const label of new Set(series.labels)) {
            pushToGroupMap(detectedByKindLabel, `${series.kind}|${label}`, index);
        }
    }

    return { detectedByKindFamily, detectedByKindLabel };
};

const buildRowUnbandedIndex = (
    rows: readonly RecurringSeriesEntityInterface[],
    zeroLinkRowIds: ReadonlySet<number>,
    claimed: ReadonlySet<number>
) => {
    const rowByKindFamily = new Map<string, RecurringSeriesEntityInterface[]>();
    const rowByKindLabel = new Map<string, RecurringSeriesEntityInterface[]>();
    for (const item of rows.filter(row => zeroLinkRowIds.has(row.id) && !claimed.has(row.id) && !isQualifiedIdentity(row.merchantKey))) {
        if (item.merchantKey.includes('|')) {
            pushToGroupMap(rowByKindFamily, `${item.kind}|${canonicalFamily(item.merchantKey)}`, item);
        } else {
            for (const key of [item.merchantKey, normalizeRecurringDescription(item.merchantKey)]) {
                pushToGroupMap(rowByKindLabel, `${item.kind}|${key}`, item);
            }
        }
    }

    return { rowByKindFamily, rowByKindLabel };
};

const findUniqueUnbandedRow = (
    series: RecurringSeriesInterface,
    detected: readonly RecurringSeriesInterface[],
    context: ReturnType<typeof buildDetectedUnbandedIndex> &
        ReturnType<typeof buildRowUnbandedIndex> & { readonly claimed: ReadonlySet<number> },
    matchesCycle: (series: RecurringSeriesInterface, row: RecurringSeriesEntityInterface) => boolean
): RecurringSeriesEntityInterface | null => {
    const unbandedRows = [
        ...new Set([
            ...(context.rowByKindFamily.get(`${series.kind}|${canonicalFamily(series.merchantKey)}`) ?? []),
            ...series.labels.flatMap(label => context.rowByKindLabel.get(`${series.kind}|${label}`) ?? [])
        ])
    ].filter(item => !context.claimed.has(item.id) && matchesCycle(series, item));
    if (unbandedRows.length !== 1) {
        return null;
    }
    const [item] = unbandedRows;
    const candidateIndices = item.merchantKey.includes('|')
        ? (context.detectedByKindFamily.get(`${item.kind}|${canonicalFamily(item.merchantKey)}`) ?? [])
        : [
              ...new Set(
                  [item.merchantKey, normalizeRecurringDescription(item.merchantKey)].flatMap(
                      key => context.detectedByKindLabel.get(`${item.kind}|${key}`) ?? []
                  )
              )
          ];

    return candidateIndices.filter(candidateIndex => matchesCycle(detected[candidateIndex], item)).length === 1 ? item : null;
};

export const resolveKeyedRows = (
    detected: readonly RecurringSeriesInterface[],
    storedRows: readonly RecurringSeriesEntityInterface[],
    historicalCharges: readonly RecurringChargeInterface[],
    zeroLinkRowIds: ReadonlySet<number>
): (RecurringSeriesEntityInterface | null)[] => {
    const rows = storedRows.flatMap(row => storedKeyVariants(row.merchantKey).map(merchantKey => ({ ...row, merchantKey })));
    const exactRows = buildExactRows(detected, rows);
    const matchesCycle = createCycleMatcher(historicalCharges);
    const qualifiedRows = resolveQualifiedRows(detected, rows, exactRows, matchesCycle);
    const claimed = new Set([...exactRows, ...qualifiedRows].filter(isDefined).map(item => item.id));
    const context = { claimed, ...buildDetectedUnbandedIndex(detected), ...buildRowUnbandedIndex(rows, zeroLinkRowIds, claimed) };
    const storedById = new Map(storedRows.map(row => [row.id, row]));

    return detected.map((series, index) => {
        const row = exactRows[index] ?? qualifiedRows[index] ?? findUniqueUnbandedRow(series, detected, context, matchesCycle);
        if (isDefined(row)) {
            claimed.add(row.id);
        }

        return isDefined(row) ? (storedById.get(row.id) ?? null) : null;
    });
};
