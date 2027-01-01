import {
    AccountBalanceRepository,
    AccountTypeEnum,
    DEFAULT_TRANSACTION_FILTER,
    RUNWAY_WINDOW_MONTHS,
    StatisticsRepository
} from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { RUNWAY_MINIMUM_MONTHS } from '../../runway/constant/runway-minimum-months.constant';
import { computeRunway } from '../../runway/utils/compute-runway.util';
import { fillRunwaySeriesMonths } from '../../runway/utils/fill-runway-series-months.util';

import type { FinanceQueryBalanceRunwayInterface } from '../interface/finance-query-balance-runway.interface';
import type { BalanceAccountInterface } from '@budgie/contracts';

export class BalanceQueryService extends Context.Service<BalanceQueryService>()('@budgie/app/BalanceQueryService', {
    make: Effect.gen(function* () {
        const accountBalanceRepository = yield* AccountBalanceRepository;
        const statisticsRepository = yield* StatisticsRepository;

        return {
            accounts: (defaultInstrumentId: number) =>
                Effect.map(accountBalanceRepository.getHomeAccountRows(defaultInstrumentId), (rows): readonly BalanceAccountInterface[] =>
                    rows.map(
                        ({
                            account,
                            instrument,
                            balance,
                            convertedBalance,
                            hasRate,
                            isSharedByOther,
                            debtOutstandingAmount,
                            convertedDebtOutstandingAmount
                        }) => ({
                            id: account.id,
                            title: account.title,
                            type: account.type,
                            debtType: account.debtType,
                            isActive: account.isActive,
                            includeInNetWorth: account.includeInNetWorth,
                            isSharedByOther: isSharedByOther === 1,
                            isValued: hasRate,
                            instrument: { id: instrument.id, code: instrument.code, symbol: instrument.symbol, type: instrument.type },
                            balance,
                            convertedBalance,
                            debtOutstanding:
                                account.type === AccountTypeEnum.DEBT
                                    ? { amount: debtOutstandingAmount, convertedAmount: convertedDebtOutstandingAmount }
                                    : null
                        })
                    )
                ),

            netWorth: (defaultInstrumentId: number) =>
                Effect.map(accountBalanceRepository.getNetWorth(defaultInstrumentId), rows => rows.at(0)?.netWorth ?? 0),

            runway: Effect.fn('BalanceQueryService.runway')(function* (defaultInstrumentId: number, isCryptoIncluded: boolean) {
                const [seriesRows, liquidRows] = yield* Effect.all(
                    [
                        statisticsRepository.getFinanceRunwaySeriesQuery(
                            DEFAULT_TRANSACTION_FILTER,
                            defaultInstrumentId,
                            RUNWAY_WINDOW_MONTHS,
                            isCryptoIncluded
                        ),
                        accountBalanceRepository.getLiquidTotal(defaultInstrumentId, isCryptoIncluded)
                    ],
                    { concurrency: 'unbounded' }
                );
                const referenceDate = yield* DateTime.nowAsDate;
                const computation = computeRunway({
                    series: fillRunwaySeriesMonths(seriesRows, referenceDate),
                    liquid: liquidRows.at(0)?.total ?? 0,
                    irregularMonthlyAmounts: [],
                    isAllIn: true,
                    referenceDate
                });
                const runway: FinanceQueryBalanceRunwayInterface = {
                    computation,
                    isValued: seriesRows.every(row => row.incomeComplete && row.expenseComplete),
                    hasEnoughHistory: computation.monthsUsed >= RUNWAY_MINIMUM_MONTHS
                };

                return runway;
            })
        };
    })
}) {
    static readonly layer = Layer.effect(BalanceQueryService, BalanceQueryService.make).pipe(
        Layer.provide([AccountBalanceRepository.layer, StatisticsRepository.layer])
    );
}
