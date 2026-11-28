import { FinanceChatToolEnum, makeFinanceToolDefinition } from '@budgie/ai';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined } from '@rnw-community/shared';

import { BalanceQueryService } from '../../finance-query/service/balance-query.service';
import { FINANCE_TOOL_DESCRIPTION, FINANCE_TOOL_NOTE } from '../constant/finance-tool-text.constant';
import { FinanceToolContextService } from '../service/finance-tool-context.service';
import { formatFinanceDay } from '../utils/format-finance-day.util';

import type { FinanceToolResultInterface } from '@budgie/ai';

export class NetWorthAndRunwayTool extends Context.Service<NetWorthAndRunwayTool>()('@budgie/app/NetWorthAndRunwayTool', {
    make: Effect.gen(function* () {
        const balanceQueryService = yield* BalanceQueryService;
        const toolContextService = yield* FinanceToolContextService;
        const monthsPrecision = 10;

        const buildNote = (hasEnoughHistory: boolean, runwayMonths: number | null): string | null => {
            if (!hasEnoughHistory) {
                return FINANCE_TOOL_NOTE.RUNWAY_NEEDS_HISTORY;
            }

            return isDefined(runwayMonths) ? null : FINANCE_TOOL_NOTE.RUNWAY_NOT_FINITE;
        };

        return makeFinanceToolDefinition(
            FinanceChatToolEnum.NET_WORTH_AND_RUNWAY,
            FINANCE_TOOL_DESCRIPTION[FinanceChatToolEnum.NET_WORTH_AND_RUNWAY],
            Schema.Struct({}),
            Effect.fn('NetWorthAndRunwayTool.run')(function* () {
                const context = yield* toolContextService.load();
                const [netWorth, runway] = yield* Effect.all(
                    [
                        balanceQueryService.netWorth(context.instrumentId),
                        balanceQueryService.runway(context.instrumentId, context.isRunwayCryptoIncluded)
                    ],
                    { concurrency: 'unbounded' }
                );
                const { computation, hasEnoughHistory } = runway;
                const historyFields = [
                    { key: 'monthly_spending', value: context.formatAmount(computation.burn) },
                    { key: 'monthly_income', value: context.formatAmount(computation.income) },
                    { key: 'monthly_net', value: context.formatAmount(computation.net) },
                    ...(isDefined(computation.runwayMonths)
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
                        { key: 'liquid', value: context.formatAmount(computation.liquid) },
                        ...(hasEnoughHistory ? historyFields : [])
                    ],
                    rows: [],
                    resolvedPeriod: null,
                    resolvedNames: [],
                    note: buildNote(hasEnoughHistory, computation.runwayMonths)
                };

                return result;
            })
        );
    })
}) {
    static readonly layer = Layer.effect(NetWorthAndRunwayTool, NetWorthAndRunwayTool.make).pipe(
        Layer.provide([BalanceQueryService.layer, FinanceToolContextService.layer])
    );
}
