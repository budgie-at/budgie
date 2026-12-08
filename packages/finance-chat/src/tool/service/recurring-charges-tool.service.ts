import { format } from 'date-fns/format';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined } from '@rnw-community/shared';

import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { makeFinanceToolDefinition } from '../../engine/utils/make-finance-tool-definition.util';
import { FinanceRecurringQuery } from '../../query/service/finance-recurring-query.service';
import { FINANCE_TOOL_DESCRIPTION, FINANCE_TOOL_NOTE } from '../constant/finance-tool-text.constant';

import { FinanceToolContextService } from './finance-tool-context.service';

import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';

export class RecurringChargesTool extends Context.Service<RecurringChargesTool>()('@budgie/finance-chat/RecurringChargesTool', {
    make: Effect.gen(function* () {
        const recurringQuery = yield* FinanceRecurringQuery;
        const toolContextService = yield* FinanceToolContextService;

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
                const { charges, summary } = yield* recurringQuery.charges(context.now);
                const result: FinanceToolResultInterface = {
                    summary: [
                        { key: 'monthly_total', value: context.formatAmount(summary.committedMonthly) },
                        { key: 'count', value: String(summary.committedCount) }
                    ],
                    rows: [...charges]
                        .sort((first, second) => second.monthlyEquivalent - first.monthlyEquivalent)
                        .map(charge => [
                            { key: 'name', value: charge.title },
                            { key: 'amount', value: context.formatAmount(charge.amount) },
                            { key: 'per_month', value: context.formatAmount(charge.monthlyEquivalent) },
                            { key: 'interval', value: String(charge.cadenceInterval) },
                            { key: 'unit', value: charge.cadenceUnit.toLowerCase() },
                            ...(isDefined(charge.nextDate) ? [{ key: 'next', value: format(charge.nextDate, 'yyyy-MM-dd') }] : [])
                        ]),
                    resolvedPeriod: null,
                    periods: [],
                    resolvedNames: [],
                    note: buildNote(charges.length, summary.hasAveragedBills)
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
