import { AccountBalanceRepository, AccountTypeEnum, convertFromMicroUnits, getDebtLedgerBalance } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { dayToEpochDay } from '../../@generic/utils/day-to-epoch-day.util';
import { findLastIndexOnOrBefore } from '../../@generic/utils/find-last-index-on-or-before.util';
import { formatUtcDay } from '../../@generic/utils/format-utc-day.util';
import { InstrumentMarketEventRepository } from '../../market-data/repository/instrument-market-event.repository';
import { DailyValuationService } from '../../valuation/service/daily-valuation.service';
import { allocateSplitCorrections } from '../utils/allocate-split-corrections.util';

import { WealthSplitService } from './wealth-split.service';

import type { PricePointInterface } from '../../valuation/interface/price-point.interface';
import type { PriceSeriesInterface } from '../../valuation/interface/price-series.interface';
import type { SyncPriceSeriesInterface } from '../../valuation/interface/sync-price-series.interface';
import type { DebtDailyChangeInterface } from '../interface/debt-daily-change.interface';
import type { NetWorthPointInterface } from '../interface/net-worth-point.interface';
import type { WealthAccountSeriesInterface } from '../interface/wealth-account-series.interface';
import type { WealthSeriesPointInterface } from '../interface/wealth-series-point.interface';
import type { AccountEntityInterface } from '@budgie/contracts';

export class WealthSeriesService extends Context.Service<WealthSeriesService>()('@budgie/market/WealthSeriesService', {
    make: Effect.gen(function* () {
        const accountBalanceRepository = yield* AccountBalanceRepository;
        const instrumentMarketEventRepository = yield* InstrumentMarketEventRepository;
        const dailyValuationService = yield* DailyValuationService;
        const wealthSplitService = yield* WealthSplitService;
        const MS_PER_DAY = 86_400_000;
        const FAR_ESTIMATE_DAYS = 30;
        const IDENTITY_POINT: PricePointInterface = { price: 1, isEstimated: false, isFarEstimated: false, sourceDay: null };
        const EMPTY_DAYS: readonly string[] = [];
        const EMPTY_SERIES: WealthAccountSeriesInterface[] = [];
        const epochDayToDay = (epochDay: number) => formatUtcDay(new Date(epochDay * MS_PER_DAY));
        const readVectorValue = (vector: Float64Array | null, index: number) => {
            if (!isDefined(vector)) {
                return null;
            }

            const value = vector[index];

            return Number.isNaN(value) ? null : value;
        };

        const groupByAccount = <Row extends { readonly accountId: number }>(rows: readonly Row[]) => {
            const byAccount = new Map<number, Row[]>();

            for (const row of rows) {
                const group = byAccount.get(row.accountId);

                if (isDefined(group)) {
                    group.push(row);
                } else {
                    byAccount.set(row.accountId, [row]);
                }
            }

            return byAccount;
        };

        const isDebt = (account: Pick<AccountEntityInterface, 'type'>) => account.type === AccountTypeEnum.DEBT;

        const isOwn = (point: PricePointInterface, day: string) =>
            isDefined(point.price) && !point.isEstimated && (point.sourceDay ?? day) <= day;

        const findCarry = (series: PriceSeriesInterface, day: string, lastOwnDay: string | null) => {
            const earlierIndex = findLastIndexOnOrBefore(series.days, day);
            const earlierDay = series.days[earlierIndex];
            const isSuperseded = isDefined(lastOwnDay) && !(isDefined(earlierDay) && earlierDay >= lastOwnDay);
            const sampleIndex = Math.max(earlierIndex, 0);

            return { sampleIndex, sample: isSuperseded ? null : series.prices[sampleIndex] };
        };

        const toDebtMovements = (
            account: Pick<AccountEntityInterface, 'createdAt' | 'debtType' | 'targetBalance'>,
            changes: readonly DebtDailyChangeInterface[]
        ) => {
            const isLegacy = changes.every(change => change.openedAmount === 0);
            const createdDay = formatUtcDay(account.createdAt);
            const firstChangeDay = changes.at(0)?.day ?? createdDay;
            const startDay = firstChangeDay < createdDay ? firstChangeDay : createdDay;
            const timeline = isLegacy ? [{ day: startDay, openedAmount: 0, closedAmount: 0 }, ...changes] : changes;
            let openedAmount = 0;
            let closedAmount = 0;
            let previousBalance = 0;

            return timeline.map(change => {
                openedAmount += change.openedAmount;
                closedAmount += change.closedAmount;

                const balance = getDebtLedgerBalance(closedAmount, account.debtType, isLegacy ? account.targetBalance : openedAmount);
                const units = balance - previousBalance;

                previousBalance = balance;

                return { epochDay: dayToEpochDay(change.day), units };
            });
        };

        const computeDeltas = (
            movements: readonly { readonly epochDay: number; readonly units: number }[],
            balance: number,
            range: { readonly startEpochDay: number; readonly todayEpochDay: number; readonly dayCount: number }
        ) => {
            const deltas = new Float64Array(range.dayCount);
            let initialUnits = 0;
            let totalUnits = 0;
            let firstEpochDay = range.todayEpochDay;

            for (const movement of movements) {
                const clampedEpochDay = movement.epochDay > range.todayEpochDay ? range.todayEpochDay : movement.epochDay;

                if (clampedEpochDay < firstEpochDay) {
                    firstEpochDay = clampedEpochDay;
                }

                totalUnits += movement.units;

                if (clampedEpochDay < range.startEpochDay) {
                    initialUnits += movement.units;
                } else {
                    deltas[clampedEpochDay - range.startEpochDay] += movement.units;
                }
            }

            return {
                deltas,
                initialUnits,
                residual: balance - totalUnits,
                firstIndex: firstEpochDay <= range.startEpochDay ? 0 : firstEpochDay - range.startEpochDay
            };
        };

        const resolveCarried = (
            series: PriceSeriesInterface,
            sampleInfo: { readonly sampleIndex: number; readonly sample: number | null | undefined },
            rate: number | null,
            fallback: PricePointInterface
        ): PricePointInterface =>
            isDefined(sampleInfo.sample) && isDefined(rate)
                ? {
                      price: sampleInfo.sample * rate,
                      isEstimated: true,
                      isFarEstimated: true,
                      sourceDay: series.days[sampleInfo.sampleIndex] ?? null
                  }
                : fallback;

        const resolveCarryPoint = (
            series: PriceSeriesInterface,
            cursor: { readonly beforeIndex: number; readonly lastOwnDay: string | null },
            quote: { readonly vector: Float64Array | null; readonly index: number }
        ): PricePointInterface | null => {
            const earlierDay = series.days[cursor.beforeIndex];
            const isSuperseded = isDefined(cursor.lastOwnDay) && !(isDefined(earlierDay) && earlierDay >= cursor.lastOwnDay);

            if (isSuperseded) {
                return null;
            }

            const sampleIndex = Math.max(cursor.beforeIndex, 0);
            const sample = series.prices[sampleIndex];

            if (!isDefined(sample)) {
                return null;
            }

            const rate = readVectorValue(quote.vector, quote.index);

            return isDefined(rate)
                ? {
                      price: sample * rate,
                      isEstimated: true,
                      isFarEstimated: true,
                      sourceDay: series.days[sampleIndex] ?? null
                  }
                : null;
        };

        const resolveSyncDayPoint = (
            series: PriceSeriesInterface,
            dayEpochs: readonly number[],
            vectors: {
                readonly quoteToBase: Float64Array | null;
                readonly bridge: Float64Array | null;
                readonly fallback: Float64Array | null;
            },
            cursor: { readonly beforeIndex: number; readonly dayEpoch: number; readonly index: number }
        ): PricePointInterface => {
            const beforeEpoch = dayEpochs[cursor.beforeIndex];
            const afterEpoch = dayEpochs[cursor.beforeIndex + 1];
            const beforeGap = isDefined(beforeEpoch) ? cursor.dayEpoch - beforeEpoch : Number.POSITIVE_INFINITY;
            const afterGap = isDefined(afterEpoch) ? afterEpoch - cursor.dayEpoch : Number.POSITIVE_INFINITY;
            const nearestGap = Math.min(beforeGap, afterGap);
            const sampleIndex = series.isNearest && afterGap < beforeGap ? cursor.beforeIndex + 1 : cursor.beforeIndex;
            const pricedGap = series.isNearest ? nearestGap : beforeGap;
            const samplePrice = series.prices[sampleIndex];
            const quoteRate = pricedGap <= series.carryDays ? readVectorValue(vectors.quoteToBase, cursor.index) : null;

            if (isDefined(samplePrice) && isDefined(quoteRate)) {
                return {
                    price: samplePrice * quoteRate,
                    isEstimated: false,
                    isFarEstimated: false,
                    sourceDay: series.days[sampleIndex] ?? null
                };
            }

            const bridgedPrice = readVectorValue(vectors.bridge, cursor.index);

            return isDefined(bridgedPrice)
                ? { price: bridgedPrice, isEstimated: false, isFarEstimated: false, sourceDay: null }
                : {
                      price: readVectorValue(vectors.fallback, cursor.index),
                      isEstimated: series.isEstimable,
                      isFarEstimated: series.isEstimable && nearestGap > FAR_ESTIMATE_DAYS,
                      sourceDay: null
                  };
        };

        const resolvePricesSync = (
            series: PriceSeriesInterface,
            sync: SyncPriceSeriesInterface,
            days: readonly string[],
            seed: { readonly fromEpochDay: number; readonly seedDay: string | null; readonly seedPoint: PricePointInterface | null }
        ) => {
            const sampleDays = series.days;
            const sampleLength = sampleDays.length;
            const vectors = {
                quoteToBase: sync.resolveQuoteToBase(days),
                bridge: sync.resolveBridgePrice(days, seed.fromEpochDay),
                fallback: sync.resolveFallbackPrice(days)
            };
            const sampleDatedMask = sync.resolveHasDatedRate(days, true);
            const fallbackDatedMask = sync.resolveHasDatedRate(days, false);
            let beforeIndex = isNotEmptyArray(sampleDays) ? findLastIndexOnOrBefore(sampleDays, days[0]) : -1;
            let lastOwnPoint: PricePointInterface | null =
                isDefined(seed.seedPoint) && isDefined(seed.seedPoint.price) && !seed.seedPoint.isEstimated ? seed.seedPoint : null;
            let lastOwnDay = isDefined(lastOwnPoint) ? (lastOwnPoint.sourceDay ?? seed.seedDay) : null;
            const resolvedPoints: PricePointInterface[] = [];

            for (let index = 0; index < days.length; index += 1) {
                const day = days[index];

                while (beforeIndex + 1 < sampleLength && sampleDays[beforeIndex + 1] <= day) {
                    beforeIndex += 1;
                }

                const point = resolveSyncDayPoint(series, sync.dayEpochs, vectors, {
                    beforeIndex,
                    dayEpoch: seed.fromEpochDay + index,
                    index
                });
                const own = isOwn(point, day);
                let resolved = point;

                if (!own && !(series.isPegged && isDefined(point.price))) {
                    const carried = resolveCarryPoint(series, { beforeIndex, lastOwnDay }, { vector: vectors.quoteToBase, index });

                    resolved = carried ?? (isDefined(lastOwnPoint) ? { ...lastOwnPoint, isEstimated: true } : point);
                }

                lastOwnPoint = own ? point : lastOwnPoint;
                lastOwnDay = own ? (point.sourceDay ?? day) : lastOwnDay;
                const datedMask = isDefined(resolved.sourceDay) ? sampleDatedMask : fallbackDatedMask;
                const isDated = resolved.isEstimated || !isDefined(datedMask) || datedMask[index] !== 0;

                resolvedPoints.push(isDated ? resolved : { ...resolved, isEstimated: true });
            }

            return { fromEpochDay: seed.fromEpochDay, points: resolvedPoints, isIdentity: false };
        };

        const resolvePrices = Effect.fnUntraced(function* (series: PriceSeriesInterface, fromDay: string, toDay: string) {
            const seedDay = yield* series.lastBridgeDay(fromDay);
            const seedPoint = isDefined(seedDay) ? yield* dailyValuationService.resolve(series, seedDay) : null;
            const fromEpochDay = dayToEpochDay(fromDay);
            const { sync } = series;

            if (isDefined(sync) && sync.isIdentity && !isDefined(seedDay)) {
                return { fromEpochDay, points: null, isIdentity: true };
            }

            const days = dailyValuationService.buildDayRange(fromDay, toDay);

            if (isDefined(sync) && isNotEmptyArray(days) && fromDay >= sync.fromDay && toDay <= sync.toDay) {
                return resolvePricesSync(series, sync, days, { fromEpochDay, seedDay, seedPoint });
            }

            let lastOwnPoint: PricePointInterface | null =
                isDefined(seedPoint) && isDefined(seedPoint.price) && !seedPoint.isEstimated ? seedPoint : null;
            let lastOwnDay = isDefined(lastOwnPoint) ? (lastOwnPoint.sourceDay ?? seedDay) : null;
            const points = yield* dailyValuationService.resolveDays(series, days);
            const resolvedPoints: PricePointInterface[] = [];

            for (let index = 0; index < days.length; index += 1) {
                const day = days[index];
                const point = points[index];
                const own = isOwn(point, day);
                let resolved = point;

                if (!own && !(series.isPegged && isDefined(point.price))) {
                    const sampleInfo = findCarry(series, day, lastOwnDay);
                    const rate = isDefined(sampleInfo.sample) ? yield* series.quoteToBase(day) : null;
                    const fallback = isDefined(lastOwnPoint) ? { ...lastOwnPoint, isEstimated: true } : point;

                    resolved = resolveCarried(series, sampleInfo, rate, fallback);
                }

                const isDated = resolved.isEstimated || (yield* series.hasDatedRate(day, resolved.sourceDay));

                lastOwnPoint = own ? point : lastOwnPoint;
                lastOwnDay = own ? (point.sourceDay ?? day) : lastOwnDay;
                resolvedPoints.push(isDated ? resolved : { ...resolved, isEstimated: true });
            }

            return { fromEpochDay, points: resolvedPoints, isIdentity: false };
        });

        const loadFrom = Effect.fn('WealthSeriesService.loadFrom')(function* (
            baseInstrumentId: number,
            pickStartDay: (earliestChangeDay: string, todayDay: string) => string,
            collectTotals: boolean
        ) {
            const accounts = yield* accountBalanceRepository.getNetWorthAccountBalances(baseInstrumentId);

            if (isEmptyArray(accounts)) {
                return { days: EMPTY_DAYS, totals: null, series: EMPTY_SERIES };
            }

            const now = yield* DateTime.nowAsDate;
            const todayDay = formatUtcDay(now);
            const debtIds = accounts.filter(isDebt).map(account => account.accountId);
            const ledgerIds = accounts.filter(account => !isDebt(account)).map(account => account.accountId);
            const { debtChanges, ledgerChanges, splits } = yield* Effect.all(
                {
                    debtChanges: isNotEmptyArray(debtIds) ? accountBalanceRepository.getDailyDebtChanges(debtIds) : Effect.succeed([]),
                    ledgerChanges: isNotEmptyArray(ledgerIds)
                        ? accountBalanceRepository.getDailyLedgerChanges(ledgerIds)
                        : Effect.succeed([]),
                    splits: instrumentMarketEventRepository.findSplits(accounts.map(account => account.instrument.id))
                },
                { concurrency: 'unbounded' }
            );
            const debtByAccount = groupByAccount(debtChanges);
            const ledgerByAccount = groupByAccount(ledgerChanges);
            const movementsByAccount = new Map(
                accounts.map(account => [
                    account.accountId,
                    isDebt(account)
                        ? toDebtMovements(account, debtByAccount.get(account.accountId) ?? [])
                        : (ledgerByAccount.get(account.accountId) ?? []).map(change => ({
                              epochDay: change.epochDay,
                              units: change.amount
                          }))
                ])
            );
            const todayEpochDay = dayToEpochDay(todayDay);
            let earliestChangeEpochDay = todayEpochDay;

            for (const movements of movementsByAccount.values()) {
                for (const movement of movements) {
                    if (movement.epochDay < earliestChangeEpochDay) {
                        earliestChangeEpochDay = movement.epochDay;
                    }
                }
            }

            const earliestChangeDay = earliestChangeEpochDay === todayEpochDay ? todayDay : epochDayToDay(earliestChangeEpochDay);
            const startDay = pickStartDay(earliestChangeDay, todayDay);
            const startEpochDay = dayToEpochDay(startDay);
            const instruments = [...new Map(accounts.map(account => [account.instrument.id, account.instrument])).values()];
            const holderIdsOf = (id: number) => accounts.filter(account => account.instrument.id === id).map(account => account.accountId);
            const firstChangeEpochDay = (id: number) => {
                let earliest = startEpochDay;

                for (const accountId of holderIdsOf(id)) {
                    const accountEpochDay = ledgerByAccount.get(accountId)?.at(0)?.epochDay;

                    if (isDefined(accountEpochDay) && accountEpochDay < earliest) {
                        earliest = accountEpochDay;
                    }
                }

                return earliest;
            };
            const firstChangeDay = (id: number) => {
                const epochDay = firstChangeEpochDay(id);

                return epochDay === startEpochDay ? startDay : epochDayToDay(epochDay);
            };
            const seriesFromEpochDay = [...new Set(splits.map(split => split.instrumentId))].reduce(
                (earliest, instrumentId) => Math.min(earliest, firstChangeEpochDay(instrumentId)),
                startEpochDay
            );
            const seriesFromDay = seriesFromEpochDay === startEpochDay ? startDay : epochDayToDay(seriesFromEpochDay);
            const splitHolderIds = accounts
                .filter(account => splits.some(split => split.instrumentId === account.instrument.id))
                .map(account => account.accountId);
            const { unitEntries, seriesLoader } = yield* Effect.all(
                {
                    unitEntries: isNotEmptyArray(splitHolderIds)
                        ? accountBalanceRepository.getLedgerUnitEntries(splitHolderIds)
                        : Effect.succeed([]),
                    seriesLoader: dailyValuationService.makeSeriesLoader(baseInstrumentId, seriesFromDay, todayDay, instruments)
                },
                { concurrency: 'unbounded' }
            );
            const days = dailyValuationService.buildDayRange(startDay, todayDay);
            const dayCount = days.length;
            const lastIndex = dayCount - 1;
            const totals = collectTotals
                ? {
                      values: new Float64Array(dayCount),
                      assets: new Float64Array(dayCount),
                      liabilities: new Float64Array(dayCount),
                      estimated: new Uint8Array(dayCount)
                  }
                : null;
            const range = { startEpochDay, todayEpochDay, dayCount };
            const groups = yield* Effect.forEach(
                instruments,
                Effect.fnUntraced(function* (instrument) {
                    const holders = accounts.filter(account => account.instrument.id === instrument.id);
                    const holderIds = holderIdsOf(instrument.id);
                    const instrumentSplits = splits.filter(split => split.instrumentId === instrument.id);
                    const priceFromDay = isDefined(instrumentSplits.at(0)) ? firstChangeDay(instrument.id) : startDay;
                    const series = yield* seriesLoader.load(instrument);
                    const resolved = yield* resolvePrices(series, priceFromDay, todayDay);
                    const priceOffset = startEpochDay - resolved.fromEpochDay;
                    const splitMovements = isDefined(instrumentSplits.at(0))
                        ? yield* wealthSplitService.toSplitMovements(
                              unitEntries.filter(entry => holderIds.includes(entry.accountId)),
                              day =>
                                  resolved.isIdentity
                                      ? IDENTITY_POINT
                                      : (resolved.points?.[dayToEpochDay(day) - resolved.fromEpochDay] ?? null),
                              baseInstrumentId,
                              seriesLoader
                          )
                        : [];
                    const adjustmentsByAccount = new Map(
                        [...groupByAccount(splitMovements)].map(([accountId, movements]) => [
                            accountId,
                            allocateSplitCorrections(instrumentSplits, movements).settledRecognised
                        ])
                    );

                    return holders.map((account): WealthAccountSeriesInterface => {
                        const splitAdjustments = adjustmentsByAccount.get(account.accountId) ?? [];
                        const splitBasis = wealthSplitService.prepareSplitBasis(splitAdjustments);
                        const { deltas, initialUnits, residual, firstIndex } = computeDeltas(
                            movementsByAccount.get(account.accountId) ?? [],
                            account.balance,
                            range
                        );
                        const points: WealthSeriesPointInterface[] | null = isDefined(totals) ? null : [];
                        let runningUnits = initialUnits;

                        for (let index = 0; index < dayCount; index += 1) {
                            runningUnits += deltas[index];
                            const units = index < firstIndex ? 0 : convertFromMicroUnits(runningUnits + residual);
                            const day = days[index];
                            let value = 0;
                            let isEstimated = false;

                            if (index === lastIndex) {
                                value = isDefined(account.convertedBalance) ? convertFromMicroUnits(account.convertedBalance) : 0;
                                isEstimated = units !== 0 && !isDefined(account.convertedBalance);
                            } else {
                                const basisUnits = isDefined(splitBasis)
                                    ? wealthSplitService.toCurrentBasis(splitBasis, day, units)
                                    : units;
                                const point = resolved.isIdentity ? IDENTITY_POINT : resolved.points?.[priceOffset + index];

                                if (basisUnits !== 0 && isDefined(point) && isDefined(point.price)) {
                                    value = basisUnits * point.price;
                                    ({ isEstimated } = point);
                                } else if (basisUnits !== 0) {
                                    isEstimated = true;
                                }
                            }

                            if (isDefined(totals)) {
                                totals.values[index] += value;
                                totals.assets[index] += Math.max(value, 0);
                                totals.liabilities[index] += Math.min(value, 0);

                                if (isEstimated) {
                                    totals.estimated[index] = 1;
                                }
                            } else if (isDefined(points)) {
                                points.push({ day, units, value, isEstimated });
                            }
                        }

                        return { accountId: account.accountId, instrumentId: instrument.id, points: points ?? [], splitAdjustments };
                    });
                }),
                { concurrency: 'unbounded' }
            );

            return { days, totals, series: isDefined(totals) ? [] : groups.flat() };
        });

        return {
            loadSplitHoldings: (baseInstrumentId: number, accounts: readonly Pick<AccountEntityInterface, 'id' | 'instrumentId'>[]) =>
                wealthSplitService.loadSplitHoldings(baseInstrumentId, accounts),
            load: (baseInstrumentId: number, fromDay: string | null) =>
                Effect.map(
                    loadFrom(baseInstrumentId, earliestChangeDay => fromDay ?? earliestChangeDay, false),
                    result => result.series
                ),
            loadNetWorth: Effect.fn('WealthSeriesService.loadNetWorth')(function* (baseInstrumentId: number, fromDay: string | null) {
                const { days, totals } = yield* loadFrom(
                    baseInstrumentId,
                    (earliestChangeDay, todayDay) => {
                        const requestedDay = isDefined(fromDay) && fromDay > earliestChangeDay ? fromDay : earliestChangeDay;

                        return requestedDay > todayDay ? todayDay : requestedDay;
                    },
                    true
                );

                if (!isDefined(totals)) {
                    return [];
                }

                return days.map((day, index): NetWorthPointInterface => ({
                    day,
                    value: totals.values[index],
                    assets: totals.assets[index],
                    liabilities: totals.liabilities[index],
                    isEstimated: totals.estimated[index] === 1
                }));
            })
        };
    })
}) {
    static readonly layer = Layer.effect(WealthSeriesService, WealthSeriesService.make).pipe(
        Layer.provide([
            AccountBalanceRepository.layer,
            InstrumentMarketEventRepository.layer,
            DailyValuationService.layer,
            WealthSplitService.layer
        ])
    );
}
