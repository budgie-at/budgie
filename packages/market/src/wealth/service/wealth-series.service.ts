import {
    AccountBalanceRepository,
    InstrumentRepository,
    AccountTypeEnum,
    TransactionTypeEnum,
    convertFromMicroUnits,
    getDebtLedgerBalance
} from '@budgie/contracts';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { findLastIndexOnOrBefore } from '../../@generic/utils/find-last-index-on-or-before.util';
import { formatUtcDay } from '../../@generic/utils/format-utc-day.util';
import { sumNumbers } from '../../@generic/utils/sum-numbers.util';
import { InstrumentMarketEventRepository } from '../../market-data/repository/instrument-market-event.repository';
import { MarketDataCoverageRepository } from '../../market-data/repository/market-data-coverage.repository';
import { DailyValuationService } from '../../valuation/service/daily-valuation.service';
import { allocateSplitCorrections } from '../utils/allocate-split-corrections.util';

import type { DailyUnitsInterface } from '../../valuation/interface/daily-units.interface';
import type { PricePointInterface } from '../../valuation/interface/price-point.interface';
import type { PriceSeriesInterface } from '../../valuation/interface/price-series.interface';
import type { PriceLookupType } from '../../valuation/type/price-lookup.type';
import type { AccountSplitHoldingInterface } from '../interface/account-split-holding.interface';
import type { AccountSplitMovementInterface } from '../interface/account-split-movement.interface';
import type { DebtDailyChangeInterface } from '../interface/debt-daily-change.interface';
import type { LedgerUnitEntryInterface } from '../interface/ledger-unit-entry.interface';
import type { NetWorthPointInterface } from '../interface/net-worth-point.interface';
import type { RecognisedSplitAdjustmentInterface } from '../interface/recognised-split-adjustment.interface';
import type { WealthAccountSeriesInterface } from '../interface/wealth-account-series.interface';
import type { WealthSeriesPointInterface } from '../interface/wealth-series-point.interface';
import type { AccountEntityInterface } from '@budgie/contracts';

export class WealthSeriesService extends Context.Service<WealthSeriesService>()('@budgie/market/WealthSeriesService', {
    make: Effect.gen(function* () {
        const accountBalanceRepository = yield* AccountBalanceRepository;
        const instrumentRepository = yield* InstrumentRepository;
        const instrumentMarketEventRepository = yield* InstrumentMarketEventRepository;
        const marketDataCoverageRepository = yield* MarketDataCoverageRepository;
        const dailyValuationService = yield* DailyValuationService;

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

            return timeline.map((change): DailyUnitsInterface => {
                openedAmount += change.openedAmount;
                closedAmount += change.closedAmount;

                const balance = getDebtLedgerBalance(closedAmount, account.debtType, isLegacy ? account.targetBalance : openedAmount);
                const units = balance - previousBalance;

                previousBalance = balance;

                return { day: change.day, units };
            });
        };

        const buildBackwardUnits = (movements: readonly DailyUnitsInterface[], anchor: number, fromDay: string, todayDay: string) => {
            const clamped = movements.map(movement => (movement.day > todayDay ? { ...movement, day: todayDay } : movement));
            const firstDay = clamped.reduce((earliest, movement) => (movement.day < earliest ? movement.day : earliest), todayDay);
            const residual = anchor - sumNumbers(clamped.map(movement => movement.units));

            return dailyValuationService
                .buildDailyUnits(clamped, fromDay, todayDay)
                .map(({ day, units }) => ({ day, units: day < firstDay ? 0 : convertFromMicroUnits(units + residual) }));
        };

        const toSplitMovements = (
            entries: readonly LedgerUnitEntryInterface[],
            prices: ReadonlyMap<string, PricePointInterface>,
            rateOnDay: (instrumentId: number) => PriceLookupType,
            hasDatedRate: (instrumentId: number) => PriceSeriesInterface['hasDatedRate']
        ) =>
            Effect.forEach(
                entries,
                Effect.fnUntraced(function* (entry) {
                    const units = convertFromMicroUnits(entry.amount);
                    const point = prices.get(entry.day);
                    const isAdjustment = entry.transactionType === TransactionTypeEnum.ADJUSTMENT;
                    const hasCost =
                        !isAdjustment &&
                        isDefined(entry.baseInstrumentId) &&
                        isDefined(entry.baseAmount) &&
                        entry.baseAmount !== 0 &&
                        units !== 0;
                    const costRate = hasCost && isDefined(point) ? yield* rateOnDay(entry.baseInstrumentId)(entry.day) : null;
                    const isCostRateDated =
                        hasCost && isDefined(costRate) && (yield* hasDatedRate(entry.baseInstrumentId)(entry.day, null));
                    const adjustedPrice = point?.price ?? null;

                    return {
                        accountId: entry.accountId,
                        syncId: entry.syncId,
                        entryId: entry.entryId,
                        day: entry.day,
                        createdDay: formatUtcDay(entry.createdAt),
                        updatedDay: formatUtcDay(entry.updatedAt),
                        units,
                        isAdjustment,
                        unitPrice: isDefined(costRate) ? Math.abs((convertFromMicroUnits(entry.baseAmount ?? 0) * costRate) / units) : null,
                        adjustedPrice,
                        isPriceSettled: !hasCost || (isCostRateDated && isDefined(adjustedPrice) && point?.isEstimated === false)
                    } satisfies AccountSplitMovementInterface;
                })
            );

        const carrySample = Effect.fnUntraced(function* (
            series: PriceSeriesInterface,
            day: string,
            fallback: PricePointInterface,
            lastOwnDay: string | null
        ) {
            const earlierIndex = findLastIndexOnOrBefore(series.days, day);
            const earlierDay = series.days[earlierIndex];
            const isSuperseded = isDefined(lastOwnDay) && !(isDefined(earlierDay) && earlierDay >= lastOwnDay);
            const sampleIndex = Math.max(earlierIndex, 0);
            const sample = isSuperseded ? null : series.prices[sampleIndex];
            const rate = isDefined(sample) ? yield* series.quoteToBase(day) : null;
            const carried: PricePointInterface =
                isDefined(sample) && isDefined(rate)
                    ? { price: sample * rate, isEstimated: true, isFarEstimated: true, sourceDay: series.days[sampleIndex] ?? null }
                    : fallback;

            return carried;
        });

        const resolvePrices = Effect.fnUntraced(function* (series: PriceSeriesInterface, fromDay: string, toDay: string) {
            const prices = new Map<string, PricePointInterface>();
            const seedDay = yield* series.lastBridgeDay(fromDay);
            const seedPoint = isDefined(seedDay) ? yield* dailyValuationService.resolve(series, seedDay) : null;
            let lastOwnPoint: PricePointInterface | null =
                isDefined(seedPoint) && isDefined(seedPoint.price) && !seedPoint.isEstimated ? seedPoint : null;
            let lastOwnDay: string | null = isDefined(lastOwnPoint) ? (lastOwnPoint.sourceDay ?? seedDay) : null;

            const days = dailyValuationService.buildDayRange(fromDay, toDay);
            const points = yield* dailyValuationService.resolveDays(series, days);

            for (const [index, day] of days.entries()) {
                const point = points[index];
                const isOwn = isDefined(point.price) && !point.isEstimated && (point.sourceDay ?? day) <= day;
                const fallback = isDefined(lastOwnPoint) ? { ...lastOwnPoint, isEstimated: true } : point;
                const resolved =
                    isOwn || (series.isPegged && isDefined(point.price)) ? point : yield* carrySample(series, day, fallback, lastOwnDay);

                const isDated = yield* series.hasDatedRate(day, resolved.sourceDay);

                lastOwnPoint = isOwn ? point : lastOwnPoint;
                lastOwnDay = isOwn ? (point.sourceDay ?? day) : lastOwnDay;
                prices.set(day, isDated ? resolved : { ...resolved, isEstimated: true });
            }

            return prices;
        });

        const isDebt = (account: Pick<AccountEntityInterface, 'type'>) => account.type === AccountTypeEnum.DEBT;

        const prepareSplitBasis = (adjustments: readonly RecognisedSplitAdjustmentInterface[]) => {
            if (!isNotEmptyArray(adjustments)) {
                return null;
            }

            const sharesByEventDate = new Map<string, { readonly day: string; readonly units: number }[]>();
            const splitByEventDate = new Map<string, RecognisedSplitAdjustmentInterface['splits'][number]>();

            for (const adjustment of adjustments) {
                for (const split of adjustment.splits) {
                    splitByEventDate.set(split.eventDate, split);
                    const eventShares = sharesByEventDate.get(split.eventDate);

                    if (isDefined(eventShares)) {
                        eventShares.push({ day: adjustment.day, units: split.units });
                    } else {
                        sharesByEventDate.set(split.eventDate, [{ day: adjustment.day, units: split.units }]);
                    }
                }
            }

            return [...splitByEventDate.values()]
                .sort((left, right) => left.eventDate.localeCompare(right.eventDate))
                .map(split => ({
                    split,
                    shares: sharesByEventDate.get(split.eventDate) ?? []
                }));
        };

        const toCurrentBasis = (preparedSplits: ReturnType<typeof prepareSplitBasis>, day: string, units: number) => {
            if (!isDefined(preparedSplits)) {
                return units;
            }

            let basisUnits = units;

            for (const { split, shares } of preparedSplits) {
                if (day >= split.eventDate) {
                    let pendingUnits = 0;

                    for (const share of shares) {
                        if (day < share.day) {
                            pendingUnits += share.units;
                        }
                    }

                    basisUnits += pendingUnits;
                } else {
                    let postSplitBasisUnits = 0;

                    for (const entry of split.postSplitBasisEntries) {
                        if (entry.day <= day) {
                            postSplitBasisUnits += entry.units;
                        }
                    }

                    basisUnits = (basisUnits - postSplitBasisUnits) * split.value + postSplitBasisUnits;
                }
            }

            return basisUnits;
        };

        const loadFrom = Effect.fn('WealthSeriesService.loadFrom')(function* (
            baseInstrumentId: number,
            pickStartDay: (earliestChangeDay: string, todayDay: string) => string
        ) {
            const now = yield* DateTime.nowAsDate;
            const todayDay = formatUtcDay(now);
            const accounts = yield* accountBalanceRepository.getNetWorthAccountBalances(baseInstrumentId);
            const debtAccountIds = accounts.filter(isDebt).map(account => account.accountId);
            const ledgerAccountIds = accounts.filter(account => !isDebt(account)).map(account => account.accountId);
            const { debtChanges, ledgerChanges, splits } = yield* Effect.all(
                {
                    debtChanges: isNotEmptyArray(debtAccountIds)
                        ? accountBalanceRepository.getDailyDebtChanges(debtAccountIds)
                        : Effect.succeed([]),
                    ledgerChanges: isNotEmptyArray(ledgerAccountIds)
                        ? accountBalanceRepository.getDailyLedgerChanges(ledgerAccountIds)
                        : Effect.succeed([]),
                    splits: instrumentMarketEventRepository.findSplits(accounts.map(account => account.instrument.id))
                },
                { concurrency: 'unbounded' }
            );
            const splitHolderIds = accounts
                .filter(account => splits.some(split => split.instrumentId === account.instrument.id))
                .map(account => account.accountId);
            const debtChangesByAccount = groupByAccount(debtChanges);
            const ledgerChangesByAccount = groupByAccount(ledgerChanges);
            const movementsByAccount = new Map(
                accounts.map(account => [
                    account.accountId,
                    isDebt(account)
                        ? toDebtMovements(account, debtChangesByAccount.get(account.accountId) ?? [])
                        : (ledgerChangesByAccount.get(account.accountId) ?? []).map(change => ({ day: change.day, units: change.amount }))
                ])
            );
            const startDay = pickStartDay(
                [...movementsByAccount.values()]
                    .flat()
                    .reduce((earliest, movement) => (movement.day < earliest ? movement.day : earliest), todayDay),
                todayDay
            );
            const instruments = [...new Map(accounts.map(account => [account.instrument.id, account.instrument])).values()];
            const holderIdsOf = (instrumentId: number) =>
                accounts.filter(account => account.instrument.id === instrumentId).map(account => account.accountId);
            const firstChangeDay = (instrumentId: number) =>
                holderIdsOf(instrumentId)
                    .map(accountId => ledgerChangesByAccount.get(accountId)?.at(0)?.day ?? startDay)
                    .reduce((earliest, day) => (day < earliest ? day : earliest), startDay);
            const seriesFromDay = [...new Set(splits.map(split => split.instrumentId))]
                .map(firstChangeDay)
                .reduce((earliest, day) => (day < earliest ? day : earliest), startDay);
            const { unitEntries, seriesLoader } = yield* Effect.all(
                {
                    unitEntries: isNotEmptyArray(splitHolderIds)
                        ? accountBalanceRepository.getLedgerUnitEntries(splitHolderIds)
                        : Effect.succeed([]),
                    seriesLoader: dailyValuationService.makeSeriesLoader(baseInstrumentId, seriesFromDay, todayDay)
                },
                { concurrency: 'unbounded' }
            );

            return yield* Effect.forEach(
                instruments,
                Effect.fnUntraced(function* (instrument) {
                    const holders = accounts.filter(account => account.instrument.id === instrument.id);
                    const holderIds = holderIdsOf(instrument.id);
                    const instrumentSplits = splits.filter(split => split.instrumentId === instrument.id);
                    const priceFromDay = isDefined(instrumentSplits.at(0)) ? firstChangeDay(instrument.id) : startDay;
                    const series = yield* seriesLoader.load(instrument);
                    const prices = yield* resolvePrices(series, priceFromDay, todayDay);
                    const splitMovements = isDefined(instrumentSplits.at(0))
                        ? yield* toSplitMovements(
                              unitEntries.filter(entry => holderIds.includes(entry.accountId)),
                              prices,
                              seriesLoader.rateOnDay,
                              seriesLoader.hasDatedRate
                          )
                        : [];
                    const adjustmentsByAccount = new Map(
                        [...groupByAccount(splitMovements)].map(([accountId, movements]) => [
                            accountId,
                            allocateSplitCorrections(instrumentSplits, movements).settledRecognised
                        ])
                    );

                    return holders.map((account): WealthAccountSeriesInterface => {
                        const movements = movementsByAccount.get(account.accountId) ?? [];
                        const splitAdjustments = adjustmentsByAccount.get(account.accountId) ?? [];
                        const preparedSplitBasis = prepareSplitBasis(splitAdjustments);
                        const points = buildBackwardUnits(movements, account.balance, startDay, todayDay).map(
                            ({ day, units }): WealthSeriesPointInterface => {
                                if (day === todayDay) {
                                    return {
                                        day,
                                        units,
                                        value: isDefined(account.convertedBalance) ? convertFromMicroUnits(account.convertedBalance) : 0,
                                        isEstimated: units !== 0 && !isDefined(account.convertedBalance)
                                    };
                                }

                                const point = prices.get(day);
                                const basisUnits = toCurrentBasis(preparedSplitBasis, day, units);

                                return basisUnits === 0 || !isDefined(point)
                                    ? { day, units, value: 0, isEstimated: basisUnits !== 0 }
                                    : {
                                          day,
                                          units,
                                          value: basisUnits * (point.price ?? 0),
                                          isEstimated: point.isEstimated || !isDefined(point.price)
                                      };
                            }
                        );

                        return { accountId: account.accountId, instrumentId: instrument.id, points, splitAdjustments };
                    });
                }),
                { concurrency: 'unbounded' }
            ).pipe(Effect.map(groups => groups.flat()));
        });

        return {
            loadSplitHoldings: Effect.fn('WealthSeriesService.loadSplitHoldings')(function* (
                baseInstrumentId: number,
                accounts: readonly Pick<AccountEntityInterface, 'id' | 'instrumentId'>[]
            ) {
                const splits = yield* instrumentMarketEventRepository.findSplits([
                    ...new Set(accounts.map(account => account.instrumentId))
                ]);
                const holders = accounts.filter(account => splits.some(split => split.instrumentId === account.instrumentId));

                if (!isNotEmptyArray(holders)) {
                    return [];
                }

                const entries = yield* accountBalanceRepository.getLedgerUnitEntries(holders.map(account => account.id));
                const refetches = yield* marketDataCoverageRepository.findUncompletedRefetches([
                    ...new Set(holders.map(account => account.instrumentId))
                ]);
                const pricedEntries = entries.filter(
                    entry =>
                        entry.transactionType !== TransactionTypeEnum.ADJUSTMENT &&
                        isDefined(entry.baseAmount) &&
                        entry.baseAmount !== 0 &&
                        splits.some(
                            split =>
                                split.eventDate > entry.day &&
                                holders.some(account => account.id === entry.accountId && account.instrumentId === split.instrumentId)
                        )
                );
                const priceDays = [...new Set(pricedEntries.map(entry => entry.day))].sort();
                const firstPriceDay = priceDays.at(0);
                const seriesLoader = isDefined(firstPriceDay)
                    ? yield* dailyValuationService.makeSeriesLoader(baseInstrumentId, firstPriceDay, priceDays.at(-1) ?? firstPriceDay)
                    : null;

                const uniqueInstrumentIds = [...new Set(holders.map(account => account.instrumentId))];
                const instruments = yield* instrumentRepository.findByIds(uniqueInstrumentIds);
                const instrumentById = new Map(instruments.map(instrument => [instrument.id, instrument]));
                const coveredUntilByPair = yield* marketDataCoverageRepository.findCoveredUntilByPairs(
                    instruments.map(instrument => ({
                        instrumentId: instrument.id,
                        quoteInstrumentId: instrument.quoteInstrumentId ?? baseInstrumentId
                    }))
                );

                return yield* Effect.forEach(
                    uniqueInstrumentIds,
                    Effect.fnUntraced(function* (instrumentId) {
                        const instrument = instrumentById.get(instrumentId);

                        if (!isDefined(instrument)) {
                            return [];
                        }

                        const instrumentHolders = holders.filter(account => account.instrumentId === instrumentId);
                        const instrumentEntries = entries.filter(entry =>
                            instrumentHolders.some(account => account.id === entry.accountId)
                        );
                        const instrumentPriceDays = priceDays.filter(day =>
                            pricedEntries.some(
                                entry => entry.day === day && instrumentHolders.some(account => account.id === entry.accountId)
                            )
                        );
                        const points =
                            isDefined(seriesLoader) && isNotEmptyArray(instrumentPriceDays)
                                ? yield* Effect.flatMap(seriesLoader.load(instrument), series =>
                                      Effect.flatMap(dailyValuationService.resolveDays(series, instrumentPriceDays), resolved =>
                                          Effect.forEach(Arr.zip(instrumentPriceDays, resolved), ([day, point]) =>
                                              Effect.map(series.hasDatedRate(day, point.sourceDay), isDated =>
                                                  isDated ? point : { ...point, isEstimated: true }
                                              )
                                          )
                                      )
                                  )
                                : [];
                        const movements = yield* toSplitMovements(
                            instrumentEntries,
                            new Map(Arr.zip(instrumentPriceDays, points)),
                            seriesLoader?.rateOnDay ?? (() => () => Effect.succeed(null)),
                            seriesLoader?.hasDatedRate ?? (() => () => Effect.succeed(false))
                        );

                        const coveredUntil =
                            coveredUntilByPair.get(`${instrumentId}:${instrument.quoteInstrumentId ?? baseInstrumentId}`) ?? null;
                        const isRefetchPending = (day: string) =>
                            refetches.some(refetch => refetch.instrumentId === instrumentId && day <= refetch.toDate);

                        return instrumentHolders.map((account): AccountSplitHoldingInterface => ({
                            accountId: account.id,
                            splits: splits.filter(split => split.instrumentId === instrumentId),
                            movements: movements
                                .filter(movement => movement.accountId === account.id)
                                .map(movement => (isRefetchPending(movement.day) ? { ...movement, isPriceSettled: false } : movement)),
                            coveredUntil
                        }));
                    }),
                    { concurrency: 'unbounded' }
                ).pipe(Effect.map(groups => groups.flat()));
            }),
            load: (baseInstrumentId: number, fromDay: string | null) =>
                loadFrom(baseInstrumentId, earliestChangeDay => fromDay ?? earliestChangeDay),
            loadNetWorth: Effect.fn('WealthSeriesService.loadNetWorth')(function* (baseInstrumentId: number, fromDay: string | null) {
                const series = yield* loadFrom(baseInstrumentId, (earliestChangeDay, todayDay) => {
                    const requestedDay = isDefined(fromDay) && fromDay > earliestChangeDay ? fromDay : earliestChangeDay;

                    return requestedDay > todayDay ? todayDay : requestedDay;
                });

                return [
                    ...series
                        .flatMap(account => account.points)
                        .reduce((totals, point) => {
                            const total = totals.get(point.day);

                            return totals.set(point.day, {
                                day: point.day,
                                value: (total?.value ?? 0) + point.value,
                                assets: (total?.assets ?? 0) + Math.max(point.value, 0),
                                liabilities: (total?.liabilities ?? 0) + Math.min(point.value, 0),
                                isEstimated: total?.isEstimated === true || point.isEstimated
                            });
                        }, new Map<string, NetWorthPointInterface>())
                        .values()
                ];
            })
        };
    })
}) {
    static readonly layer = Layer.effect(WealthSeriesService, WealthSeriesService.make).pipe(
        Layer.provide([
            AccountBalanceRepository.layer,
            InstrumentRepository.layer,
            InstrumentMarketEventRepository.layer,
            MarketDataCoverageRepository.layer,
            DailyValuationService.layer
        ])
    );
}
