import {
    AccountBalanceRepository,
    AccountTypeEnum,
    TransactionTypeEnum,
    convertFromMicroUnits,
    getDebtLedgerBalance
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { formatUtcDay } from '../../@generic/utils/format-utc-day.util';
import { sumNumbers } from '../../@generic/utils/sum-numbers.util';
import { InstrumentMarketEventRepository } from '../../market-data/repository/instrument-market-event.repository';
import { DailyValuationService } from '../../valuation/service/daily-valuation.service';
import { recogniseSplitAdjustments } from '../utils/recognise-split-adjustments.util';

import type { DailyUnitsInterface } from '../../valuation/interface/daily-units.interface';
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

        const toDebtMovements = (
            account: Pick<AccountEntityInterface, 'debtType' | 'targetBalance'>,
            changes: readonly DebtDailyChangeInterface[]
        ) => {
            let openedAmount = 0;
            let closedAmount = 0;
            let previousBalance = 0;

            return changes.map((change): DailyUnitsInterface => {
                openedAmount += change.openedAmount;
                closedAmount += change.closedAmount;

                const balance = convertFromMicroUnits(
                    getDebtLedgerBalance(
                        closedAmount,
                        account.debtType,
                        isPositiveNumber(openedAmount) ? openedAmount : account.targetBalance
                    )
                );
                const units = balance - previousBalance;

                previousBalance = balance;

                return { day: change.day, units };
            });
        };

        const buildBackwardUnits = (movements: readonly DailyUnitsInterface[], anchor: number, fromDay: string, todayDay: string) => {
            const clamped = movements.map(movement => (movement.day > todayDay ? { ...movement, day: todayDay } : movement));
            const firstDay = clamped.at(0)?.day ?? todayDay;
            const residual = anchor - sumNumbers(clamped.map(movement => movement.units));

            return dailyValuationService
                .buildDailyUnits(clamped, fromDay, todayDay)
                .map(({ day, units }) => ({ day, units: day < firstDay ? 0 : units + residual }));
        };

        const findSplitAdjustments = Effect.fnUntraced(function* (
            accountIds: readonly number[],
            splits: readonly InstrumentMarketEventEntityInterface[],
            series: PriceSeriesInterface
        ) {
            const entries = yield* accountBalanceRepository.getLedgerUnitEntries(accountIds);
            const movements = yield* Effect.forEach(
                entries,
                Effect.fnUntraced(function* (entry) {
                    const units = convertFromMicroUnits(entry.amount);
                    const createdDay = formatUtcDay(entry.createdAt);
                    const adjustedPrice = createdDay > entry.day ? (yield* dailyValuationService.resolve(series, entry.day)).price : null;

                    return {
                        accountId: entry.accountId,
                        entryId: entry.entryId,
                        day: entry.day,
                        createdDay,
                        units,
                        isAdjustment: entry.transactionType === TransactionTypeEnum.ADJUSTMENT,
                        unitPrice:
                            isDefined(entry.baseAmount) && units !== 0 ? Math.abs(convertFromMicroUnits(entry.baseAmount) / units) : null,
                        adjustedPrice
                    };
                })
            );

            return new Map(
                accountIds.map(accountId => [
                    accountId,
                    recogniseSplitAdjustments(
                        splits,
                        movements.filter(movement => movement.accountId === accountId)
                    )
                ])
            );
        });

        const splitFactor = (adjustments: readonly RecognisedSplitAdjustmentInterface[], day: string) =>
            adjustments.filter(adjustment => adjustment.day > day).reduce((factor, adjustment) => factor * adjustment.ratio, 1);

        return {
            load: Effect.fn('WealthSeriesService.load')(function* (baseInstrumentId: number, fromDay: string) {
                const now = yield* DateTime.nowAsDate;
                const todayDay = formatUtcDay(now);
                const accounts = yield* accountBalanceRepository.getNetWorthAccountBalances(baseInstrumentId);
                const isDebt = (account: (typeof accounts)[number]) => account.type === AccountTypeEnum.DEBT;
                const debtChanges = yield* accountBalanceRepository.getDailyDebtChanges(
                    accounts.filter(isDebt).map(account => account.accountId)
                );
                const ledgerChanges = yield* accountBalanceRepository.getDailyLedgerChanges(
                    accounts.filter(account => !isDebt(account)).map(account => account.accountId)
                );
                const splits = yield* instrumentMarketEventRepository.findSplits(accounts.map(account => account.instrument.id));
                const instruments = [...new Map(accounts.map(account => [account.instrument.id, account.instrument])).values()];

                return yield* Effect.forEach(
                    instruments,
                    Effect.fnUntraced(function* (instrument) {
                        const holders = accounts.filter(account => account.instrument.id === instrument.id);
                        const holderIds = holders.map(account => account.accountId);
                        const firstChangeDay = ledgerChanges.find(change => holderIds.includes(change.accountId))?.day ?? fromDay;
                        const seriesFromDay = firstChangeDay < fromDay ? firstChangeDay : fromDay;
                        const series = yield* dailyValuationService.loadSeries(instrument, baseInstrumentId, seriesFromDay, todayDay);
                        const instrumentSplits = splits.filter(split => split.instrumentId === instrument.id);
                        const adjustmentsByAccount = isDefined(instrumentSplits.at(0))
                            ? yield* findSplitAdjustments(holderIds, instrumentSplits, series)
                            : new Map<number, RecognisedSplitAdjustmentInterface[]>();

                        return yield* Effect.forEach(
                            holders,
                            Effect.fnUntraced(function* (account) {
                                const movements = isDebt(account)
                                    ? toDebtMovements(
                                          account,
                                          debtChanges.filter(change => change.accountId === account.accountId)
                                      )
                                    : ledgerChanges
                                          .filter(change => change.accountId === account.accountId)
                                          .map(change => ({ day: change.day, units: convertFromMicroUnits(change.amount) }));
                                const splitAdjustments = adjustmentsByAccount.get(account.accountId) ?? [];
                                const points = yield* Effect.forEach(
                                    buildBackwardUnits(movements, convertFromMicroUnits(account.balance), fromDay, todayDay),
                                    Effect.fnUntraced(function* ({ day, units }) {
                                        if (day === todayDay) {
                                            const today: WealthSeriesPointInterface = {
                                                day,
                                                units,
                                                value: isDefined(account.convertedBalance)
                                                    ? convertFromMicroUnits(account.convertedBalance)
                                                    : 0,
                                                isEstimated: false
                                            };

                                            return today;
                                        }

                                        if (units === 0) {
                                            const empty: WealthSeriesPointInterface = { day, units, value: 0, isEstimated: false };

                                            return empty;
                                        }

                                        const point = yield* dailyValuationService.resolve(series, day);
                                        const priced: WealthSeriesPointInterface = {
                                            day,
                                            units,
                                            value: units * splitFactor(splitAdjustments, day) * (point.price ?? 0),
                                            isEstimated: point.isEstimated || !isDefined(point.price)
                                        };

                                        return priced;
                                    })
                                );
                                const accountSeries: WealthAccountSeriesInterface = {
                                    accountId: account.accountId,
                                    instrumentId: instrument.id,
                                    points,
                                    splitAdjustments
                                };

                                return accountSeries;
                            })
                        );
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
