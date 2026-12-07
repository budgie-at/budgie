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

import { isDefined } from '@rnw-community/shared';

import { formatUtcDay } from '../../@generic/utils/format-utc-day.util';
import { sumNumbers } from '../../@generic/utils/sum-numbers.util';
import { InstrumentMarketEventRepository } from '../../market-data/repository/instrument-market-event.repository';
import { DailyValuationService } from '../../valuation/service/daily-valuation.service';
import { recogniseSplitAdjustments } from '../utils/recognise-split-adjustments.util';

import type { DailyUnitsInterface } from '../../valuation/interface/daily-units.interface';
import type { PricePointInterface } from '../../valuation/interface/price-point.interface';
import type { PriceSeriesInterface } from '../../valuation/interface/price-series.interface';
import type { DebtDailyChangeInterface } from '../interface/debt-daily-change.interface';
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
                byAccount.set(row.accountId, [...(byAccount.get(row.accountId) ?? []), row]);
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

                const balance = convertFromMicroUnits(
                    getDebtLedgerBalance(closedAmount, account.debtType, isLegacy ? account.targetBalance : openedAmount)
                );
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
                .map(({ day, units }) => ({ day, units: day < firstDay ? 0 : units + residual }));
        };

        const findSplitAdjustments = Effect.fnUntraced(function* (
            accountIds: readonly number[],
            baseInstrumentId: number,
            splits: readonly InstrumentMarketEventEntityInterface[],
            prices: ReadonlyMap<string, Pick<PricePointInterface, 'price'>>
        ) {
            const entries = yield* accountBalanceRepository.getLedgerUnitEntries(accountIds);
            const movements = entries.map(entry => {
                const units = convertFromMicroUnits(entry.amount);
                const createdDay = formatUtcDay(entry.createdAt);
                const isPricedInBase = entry.baseInstrumentId === baseInstrumentId && isDefined(entry.baseAmount) && units !== 0;

                return {
                    accountId: entry.accountId,
                    entryId: entry.entryId,
                    day: entry.day,
                    createdDay,
                    units,
                    isAdjustment: entry.transactionType === TransactionTypeEnum.ADJUSTMENT,
                    unitPrice: isPricedInBase ? Math.abs(convertFromMicroUnits(entry.baseAmount ?? 0) / units) : null,
                    adjustedPrice: createdDay > entry.day ? (prices.get(entry.day)?.price ?? null) : null
                };
            });
            const movementsByAccount = groupByAccount(movements);

            return new Map(
                accountIds.map(accountId => [accountId, recogniseSplitAdjustments(splits, movementsByAccount.get(accountId) ?? [])])
            );
        });

        const resolvePrices = Effect.fnUntraced(function* (series: PriceSeriesInterface, fromDay: string, toDay: string) {
            const days = dailyValuationService.buildDailyUnits([], fromDay, toDay).map(({ day }) => day);

            const points = yield* Effect.forEach(days, day => dailyValuationService.resolve(series, day));
            const firstPricedIndex = points.findIndex(point => isDefined(point.price));
            const firstPriced = points[firstPricedIndex];

            return new Map(
                days.map((day, index) => [day, index < firstPricedIndex ? { ...firstPriced, isEstimated: true } : points[index]] as const)
            );
        });

        const isDebt = (account: Pick<AccountEntityInterface, 'type'>) => account.type === AccountTypeEnum.DEBT;

        const toCurrentBasis = (adjustments: readonly RecognisedSplitAdjustmentInterface[], day: string, units: number) =>
            adjustments.reduce((basisUnits, adjustment) => {
                if (day < adjustment.splitDay) {
                    return basisUnits * adjustment.ratio;
                }

                return day < adjustment.day ? basisUnits + adjustment.units : basisUnits;
            }, units);

        return {
            load: Effect.fn('WealthSeriesService.load')(function* (baseInstrumentId: number, fromDay: string) {
                const now = yield* DateTime.nowAsDate;
                const todayDay = formatUtcDay(now);
                const { accounts, debtChanges, ledgerChanges } = yield* Db.transaction(
                    Effect.gen(function* () {
                        const netWorthAccounts = yield* accountBalanceRepository.getNetWorthAccountBalances(baseInstrumentId);
                        const debtAccountIds = netWorthAccounts.filter(isDebt).map(account => account.accountId);
                        const ledgerAccountIds = netWorthAccounts.filter(account => !isDebt(account)).map(account => account.accountId);

                        return {
                            accounts: netWorthAccounts,
                            debtChanges: yield* accountBalanceRepository.getDailyDebtChanges(debtAccountIds),
                            ledgerChanges: yield* accountBalanceRepository.getDailyLedgerChanges(ledgerAccountIds)
                        };
                    })
                );
                const debtChangesByAccount = groupByAccount(debtChanges);
                const ledgerChangesByAccount = groupByAccount(ledgerChanges);
                const splits = yield* instrumentMarketEventRepository.findSplits(accounts.map(account => account.instrument.id));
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
                const loadSeries = yield* dailyValuationService.makeSeriesLoader(baseInstrumentId, seriesFromDay, todayDay);

                return yield* Effect.forEach(
                    instruments,
                    Effect.fnUntraced(function* (instrument) {
                        const holders = accounts.filter(account => account.instrument.id === instrument.id);
                        const holderIds = holderIdsOf(instrument.id);
                        const instrumentSplits = splits.filter(split => split.instrumentId === instrument.id);
                        const priceFromDay = isDefined(instrumentSplits.at(0)) ? firstChangeDay(instrument.id) : fromDay;
                        const series = yield* loadSeries(instrument);
                        const prices = yield* resolvePrices(series, priceFromDay, todayDay);
                        const adjustmentsByAccount = isDefined(instrumentSplits.at(0))
                            ? yield* findSplitAdjustments(holderIds, baseInstrumentId, instrumentSplits, prices)
                            : new Map<number, RecognisedSplitAdjustmentInterface[]>();

                        return holders.map((account): WealthAccountSeriesInterface => {
                            const movements = isDebt(account)
                                ? toDebtMovements(account, debtChangesByAccount.get(account.accountId) ?? [])
                                : (ledgerChangesByAccount.get(account.accountId) ?? []).map(change => ({
                                      day: change.day,
                                      units: convertFromMicroUnits(change.amount)
                                  }));
                            const splitAdjustments = adjustmentsByAccount.get(account.accountId) ?? [];
                            const points = buildBackwardUnits(movements, convertFromMicroUnits(account.balance), fromDay, todayDay).map(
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

                                    return units === 0 || !isDefined(point)
                                        ? { day, units, value: 0, isEstimated: units !== 0 }
                                        : {
                                              day,
                                              units,
                                              value: toCurrentBasis(splitAdjustments, day, units) * (point.price ?? 0),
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
