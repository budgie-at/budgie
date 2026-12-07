import {
    AccountBalanceRepository,
    Db,
    AccountTypeEnum,
    TransactionTypeEnum,
    convertFromMicroUnits,
    getDebtLedgerBalance
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { findLastIndexOnOrBefore } from '../../@generic/utils/find-last-index-on-or-before.util';
import { formatUtcDay } from '../../@generic/utils/format-utc-day.util';
import { sumNumbers } from '../../@generic/utils/sum-numbers.util';
import { InstrumentMarketEventRepository } from '../../market-data/repository/instrument-market-event.repository';
import { DailyValuationService } from '../../valuation/service/daily-valuation.service';
import { recogniseSplitAdjustments } from '../utils/recognise-split-adjustments.util';

import type { DailyUnitsInterface } from '../../valuation/interface/daily-units.interface';
import type { PricePointInterface } from '../../valuation/interface/price-point.interface';
import type { PriceSeriesInterface } from '../../valuation/interface/price-series.interface';
import type { PriceLookupType } from '../../valuation/type/price-lookup.type';
import type { DebtDailyChangeInterface } from '../interface/debt-daily-change.interface';
import type { LedgerUnitEntryInterface } from '../interface/ledger-unit-entry.interface';
import type { RecognisedSplitAdjustmentInterface } from '../interface/recognised-split-adjustment.interface';
import type { WealthAccountSeriesInterface } from '../interface/wealth-account-series.interface';
import type { WealthSeriesPointInterface } from '../interface/wealth-series-point.interface';
import type { AccountEntityInterface, InstrumentMarketEventEntityInterface } from '@budgie/contracts';

export class WealthSeriesService extends Context.Service<WealthSeriesService>()('@budgie/market/WealthSeriesService', {
    make: Effect.gen(function* () {
        const accountBalanceRepository = yield* AccountBalanceRepository;
        const instrumentMarketEventRepository = yield* InstrumentMarketEventRepository;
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

        const findSplitAdjustments = Effect.fnUntraced(function* (
            entries: readonly LedgerUnitEntryInterface[],
            splits: readonly InstrumentMarketEventEntityInterface[],
            prices: ReadonlyMap<string, Pick<PricePointInterface, 'price'>>,
            rateOnDay: (instrumentId: number) => PriceLookupType
        ) {
            const movements = yield* Effect.forEach(
                entries,
                Effect.fnUntraced(function* (entry) {
                    const units = convertFromMicroUnits(entry.amount);
                    const createdDay = formatUtcDay(entry.createdAt);
                    const costRate =
                        isDefined(entry.baseInstrumentId) && isDefined(entry.baseAmount) && units !== 0
                            ? yield* rateOnDay(entry.baseInstrumentId)(entry.day)
                            : null;

                    return {
                        accountId: entry.accountId,
                        entryId: entry.entryId,
                        day: entry.day,
                        createdDay,
                        units,
                        isAdjustment: entry.transactionType === TransactionTypeEnum.ADJUSTMENT,
                        unitPrice: isDefined(costRate) ? Math.abs((convertFromMicroUnits(entry.baseAmount ?? 0) * costRate) / units) : null,
                        adjustedPrice: createdDay > entry.day ? (prices.get(entry.day)?.price ?? null) : null
                    };
                })
            );

            return new Map(
                [...groupByAccount(movements)].map(([accountId, accountMovements]) => [
                    accountId,
                    recogniseSplitAdjustments(splits, accountMovements)
                ])
            );
        });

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

            const days = dailyValuationService.buildDailyUnits([], fromDay, toDay).map(({ day }) => day);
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

        const toCurrentBasis = (adjustments: readonly RecognisedSplitAdjustmentInterface[], day: string, units: number) =>
            adjustments.reduce((basisUnits, adjustment) => {
                if (day < adjustment.splitDay) {
                    const postSplitBasisUnits = sumNumbers(
                        adjustment.postSplitBasisEntries.filter(entry => entry.day <= day).map(entry => entry.units)
                    );

                    return (basisUnits - postSplitBasisUnits) * adjustment.ratio + postSplitBasisUnits;
                }

                return day < adjustment.day ? basisUnits + adjustment.units : basisUnits;
            }, units);

        return {
            load: Effect.fn('WealthSeriesService.load')(function* (baseInstrumentId: number, fromDay: string) {
                const now = yield* DateTime.nowAsDate;
                const todayDay = formatUtcDay(now);
                const { accounts, debtChanges, ledgerChanges, splits, unitEntries } = yield* Db.transaction(
                    Effect.gen(function* () {
                        const netWorthAccounts = yield* accountBalanceRepository.getNetWorthAccountBalances(baseInstrumentId);
                        const debtAccountIds = netWorthAccounts.filter(isDebt).map(account => account.accountId);
                        const ledgerAccountIds = netWorthAccounts.filter(account => !isDebt(account)).map(account => account.accountId);
                        const instrumentSplits = yield* instrumentMarketEventRepository.findSplits(
                            netWorthAccounts.map(account => account.instrument.id)
                        );
                        const splitHolderIds = netWorthAccounts
                            .filter(account => instrumentSplits.some(split => split.instrumentId === account.instrument.id))
                            .map(account => account.accountId);

                        return {
                            accounts: netWorthAccounts,
                            debtChanges: yield* accountBalanceRepository.getDailyDebtChanges(debtAccountIds),
                            ledgerChanges: yield* accountBalanceRepository.getDailyLedgerChanges(ledgerAccountIds),
                            splits: instrumentSplits,
                            unitEntries: isNotEmptyArray(splitHolderIds)
                                ? yield* accountBalanceRepository.getLedgerUnitEntries(splitHolderIds)
                                : []
                        };
                    })
                );
                const debtChangesByAccount = groupByAccount(debtChanges);
                const ledgerChangesByAccount = groupByAccount(ledgerChanges);
                const instruments = [...new Map(accounts.map(account => [account.instrument.id, account.instrument])).values()];
                const holderIdsOf = (instrumentId: number) =>
                    accounts.filter(account => account.instrument.id === instrumentId).map(account => account.accountId);
                const firstChangeDay = (instrumentId: number) =>
                    holderIdsOf(instrumentId)
                        .map(accountId => ledgerChangesByAccount.get(accountId)?.at(0)?.day ?? fromDay)
                        .reduce((earliest, day) => (day < earliest ? day : earliest), fromDay);
                const seriesFromDay = [...new Set(splits.map(split => split.instrumentId))]
                    .map(firstChangeDay)
                    .reduce((earliest, day) => (day < earliest ? day : earliest), fromDay);
                const seriesLoader = yield* dailyValuationService.makeSeriesLoader(baseInstrumentId, seriesFromDay, todayDay);

                return yield* Effect.forEach(
                    instruments,
                    Effect.fnUntraced(function* (instrument) {
                        const holders = accounts.filter(account => account.instrument.id === instrument.id);
                        const holderIds = holderIdsOf(instrument.id);
                        const instrumentSplits = splits.filter(split => split.instrumentId === instrument.id);
                        const priceFromDay = isDefined(instrumentSplits.at(0)) ? firstChangeDay(instrument.id) : fromDay;
                        const series = yield* seriesLoader.load(instrument);
                        const prices = yield* resolvePrices(series, priceFromDay, todayDay);
                        const adjustmentsByAccount = isDefined(instrumentSplits.at(0))
                            ? yield* findSplitAdjustments(
                                  unitEntries.filter(entry => holderIds.includes(entry.accountId)),
                                  instrumentSplits,
                                  prices,
                                  seriesLoader.rateOnDay
                              )
                            : new Map<number, RecognisedSplitAdjustmentInterface[]>();

                        return holders.map((account): WealthAccountSeriesInterface => {
                            const movements = isDebt(account)
                                ? toDebtMovements(account, debtChangesByAccount.get(account.accountId) ?? [])
                                : (ledgerChangesByAccount.get(account.accountId) ?? []).map(change => ({
                                      day: change.day,
                                      units: change.amount
                                  }));
                            const splitAdjustments = adjustmentsByAccount.get(account.accountId) ?? [];
                            const points = buildBackwardUnits(movements, account.balance, fromDay, todayDay).map(
                                ({ day, units }): WealthSeriesPointInterface => {
                                    if (day === todayDay) {
                                        return {
                                            day,
                                            units,
                                            value: isDefined(account.convertedBalance)
                                                ? convertFromMicroUnits(account.convertedBalance)
                                                : 0,
                                            isEstimated: units !== 0 && !isDefined(account.convertedBalance)
                                        };
                                    }

                                    const point = prices.get(day);
                                    const basisUnits = toCurrentBasis(splitAdjustments, day, units);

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
                    })
                ).pipe(Effect.map(groups => groups.flat()));
            })
        };
    })
}) {
    static readonly layer = Layer.effect(WealthSeriesService, WealthSeriesService.make).pipe(
        Layer.provide([AccountBalanceRepository.layer, InstrumentMarketEventRepository.layer, DailyValuationService.layer])
    );
}
