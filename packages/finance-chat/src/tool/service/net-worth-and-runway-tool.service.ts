import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined, isNumber } from '@rnw-community/shared';

import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { makeFinanceToolDefinition } from '../../engine/utils/make-finance-tool-definition.util';
import { FinanceBalanceQuery } from '../../query/service/finance-balance-query.service';
import { FINANCE_TOOL_DESCRIPTION, FINANCE_TOOL_NOTE } from '../constant/finance-tool-text.constant';
import { buildAssetTotals } from '../utils/build-asset-totals.util';
import { formatFinanceDay } from '../utils/format-finance-day.util';

import { FinanceToolContextService } from './finance-tool-context.service';

import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';

export class NetWorthAndRunwayTool extends Context.Service<NetWorthAndRunwayTool>()('@budgie/finance-chat/NetWorthAndRunwayTool', {
    make: Effect.gen(function* () {
        const balanceQuery = yield* FinanceBalanceQuery;
        const toolContextService = yield* FinanceToolContextService;
        const monthsPrecision = 10;

        const buildNote = (hasEnoughHistory: boolean, runwayMonths: number | null, net: number): string | null => {
            if (!hasEnoughHistory) {
                return FINANCE_TOOL_NOTE.RUNWAY_NEEDS_HISTORY;
            }

            if (isNumber(runwayMonths)) {
                return null;
            }

            return net < 0 ? FINANCE_TOOL_NOTE.RUNWAY_BEYOND_FORECAST : FINANCE_TOOL_NOTE.RUNWAY_NOT_FINITE;
        };

        return makeFinanceToolDefinition(
            FinanceChatToolEnum.NET_WORTH_AND_RUNWAY,
            FINANCE_TOOL_DESCRIPTION[FinanceChatToolEnum.NET_WORTH_AND_RUNWAY],
            Schema.Struct({}),
            Effect.fn('NetWorthAndRunwayTool.run')(function* () {
                const context = yield* toolContextService.load();
                const [netWorth, accounts, runway] = yield* Effect.all(
                    [
                        balanceQuery.netWorth(context.instrumentId),
                        balanceQuery.accounts(context.instrumentId),
                        balanceQuery.runway(context.instrumentId, context.isRunwayCryptoIncluded)
                    ],
                    { concurrency: 'unbounded' }
                );
                const { computation, hasEnoughHistory } = runway;
                const historyFields = [
                    { key: 'monthly_spending', value: context.formatAmount(computation.burn) },
                    { key: 'monthly_income', value: context.formatAmount(computation.income) },
                    { key: 'monthly_net', value: context.formatAmount(computation.net) },
                    ...(isNumber(computation.runwayMonths)
                        ? [
                              {
                                  key: 'runway_months',
                                  value: String(Math.round(computation.runwayMonths * monthsPrecision) / monthsPrecision)
                              }
                          ]
                        : []),
                    ...(isDefined(computation.runsOutAt) ? [{ key: 'runs_out', value: formatFinanceDay(computation.runsOutAt) }] : [])
                ];
                const result: FinanceToolResultInterface = {
                    summary: [
                        { key: 'net_worth', value: context.formatAmount(netWorth) },
                        ...buildAssetTotals(accounts, context),
                        { key: 'liquid', value: context.formatAmount(computation.liquid) },
                        ...(hasEnoughHistory
                            ? historyFields
                            : [{ key: 'runway_months', value: 'unknown, there is not enough history yet to calculate it' }])
                    ],
                    rows: [],
                    resolvedPeriod: null,
                    periods: [],
                    resolvedNames: [],
                    note: buildNote(hasEnoughHistory, computation.runwayMonths, computation.net)
                };

                return result;
            })
        );
    })
}) {
    static readonly layer = Layer.effect(NetWorthAndRunwayTool, NetWorthAndRunwayTool.make).pipe(
        Layer.provide(FinanceToolContextService.layer)
    );
}
