import { startOfDay } from 'date-fns/startOfDay';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { FinanceChatVisualKindEnum } from '../../engine/enum/finance-chat-visual-kind.enum';
import { makeFinanceToolDefinition } from '../../engine/utils/make-finance-tool-definition.util';
import { FinanceRecurringQuery } from '../../query/service/finance-recurring-query.service';
import { FINANCE_TOOL_DESCRIPTION, FINANCE_TOOL_NOTE } from '../constant/finance-tool-text.constant';
import { UNVALUED_ACCOUNTS_RESULT } from '../constant/unvalued-accounts-result.constant';
import { formatFinanceDay } from '../utils/format-finance-day.util';

import { FinanceToolContextService } from './finance-tool-context.service';

import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';

export class RecurringChargesTool extends Context.Service<RecurringChargesTool>()('@budgie/finance-chat/RecurringChargesTool', {
    make: Effect.gen(function* () {
        const recurringQuery = yield* FinanceRecurringQuery;
        const toolContextService = yield* FinanceToolContextService;
        const upcomingDays = 14;
        const upcomingLimit = 5;

        const buildNote = (chargeCount: number, hasAveragedBills: boolean): string | null => {
            if (chargeCount === 0) {
                return FINANCE_TOOL_NOTE.NO_RECURRING;
            }

            return hasAveragedBills ? FINANCE_TOOL_NOTE.AVERAGED_BILLS : null;
        };

        return makeFinanceToolDefinition(
            FinanceChatToolEnum.RECURRING_CHARGES,
            FINANCE_TOOL_DESCRIPTION[FinanceChatToolEnum.RECURRING_CHARGES],
            Schema.Struct({}),
            Effect.fn('RecurringChargesTool.run')(function* () {
                const context = yield* toolContextService.load();
                const [{ charges, summary }, upcoming] = yield* Effect.all(
                    [recurringQuery.charges(context.now), recurringQuery.upcoming(context.now, upcomingDays)],
                    { concurrency: 'unbounded' }
                );

                if (upcoming.some(charge => !charge.hasRate)) {
                    return UNVALUED_ACCOUNTS_RESULT;
                }

                const hasMonthlyRates = charges.every(charge => charge.hasRate);
                const sortedCharges = hasMonthlyRates ? [...charges].sort((first, second) => second.monthlyEquivalent - first.monthlyEquivalent) : [];
                const upcomingTotal = upcoming.reduce((sum, charge) => sum + charge.amount, 0);
                const result: FinanceToolResultInterface = {
                    summary: [
                        ...(hasMonthlyRates ? [{ key: 'monthly_total', value: context.formatAmount(summary.committedMonthly) }] : []),
                        { key: 'count', value: String(summary.committedCount) },
                        { key: 'due_count_next_14_days', value: String(upcoming.length) },
                        { key: 'due_total', value: context.formatAmount(upcomingTotal) },
                        ...upcoming.slice(0, upcomingLimit).flatMap(charge => [
                            { key: 'due', value: formatFinanceDay(charge.date) },
                            { key: 'amount', value: context.formatAmount(charge.amount) },
                            { key: 'name', value: charge.title }
                        ])
                    ],
                    rows: sortedCharges.map(charge => [
                        { key: 'name', value: charge.title },
                        { key: 'amount', value: context.formatAmount(charge.amount) },
                        { key: 'per_month', value: context.formatAmount(charge.monthlyEquivalent) },
                        { key: 'interval', value: String(charge.cadenceInterval) },
                        { key: 'unit', value: charge.cadenceUnit.toLowerCase() },
                        ...(isDefined(charge.nextDate) && charge.nextDate >= startOfDay(context.now)
                            ? [{ key: 'next', value: formatFinanceDay(charge.nextDate) }]
                            : [])
                    ]),
                    resolvedPeriod: null,
                    periods: [],
                    resolvedNames: [],
                    note: hasMonthlyRates ? buildNote(charges.length, summary.hasAveragedBills) : FINANCE_TOOL_NOTE.MISSING_MONTHLY_RATES,
                    visual: isNotEmptyArray(upcoming)
                        ? {
                              kind: FinanceChatVisualKindEnum.AMOUNTS,
                              symbol: context.symbol,
                              rows: upcoming.map(charge => ({ title: charge.title, dueDate: charge.date, amount: charge.amount, limit: null }))
                          }
                        : null
                };

                return result;
            })
        );
    })
}) {
    static readonly layer = Layer.effect(RecurringChargesTool, RecurringChargesTool.make).pipe(
        Layer.provide(FinanceToolContextService.layer)
    );
}
