import { BudgetPaceStatusEnum, getInclusiveEnd } from '@budgie/budget';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined, isEmptyArray, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { makeFinanceToolDefinition } from '../../engine/utils/make-finance-tool-definition.util';
import { FinanceBudgetStatusQuery } from '../../query/service/finance-budget-status-query.service';
import { FINANCE_TOOL_ARGUMENT, FINANCE_TOOL_DESCRIPTION, FINANCE_TOOL_NOTE } from '../constant/finance-tool-text.constant';
import { buildUnresolvedNameResult } from '../utils/build-unresolved-name-result.util';
import { formatFinancePeriodLabel } from '../utils/format-finance-period-label.util';

import { FinanceToolContextService } from './finance-tool-context.service';

import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';

export class BudgetStatusTool extends Context.Service<BudgetStatusTool>()('@budgie/finance-chat/BudgetStatusTool', {
    make: Effect.gen(function* () {
        const budgetStatusQuery = yield* FinanceBudgetStatusQuery;
        const toolContextService = yield* FinanceToolContextService;
        const maxCandidates = 3;
        const argumentsSchema = Schema.Struct({
            budget: Schema.optionalKey(Schema.String.annotate({ description: FINANCE_TOOL_ARGUMENT.BUDGET }))
        });
        const noBudgetResult: FinanceToolResultInterface = {
            summary: [],
            rows: [],
            resolvedPeriod: null,
            periods: [],
            resolvedNames: [],
            note: FINANCE_TOOL_NOTE.NO_BUDGET
        };

        const findMain = Effect.fnUntraced(function* (now: Date) {
            const main = yield* budgetStatusQuery.main(now);

            return [main].filter(isDefined);
        });

        const findByName = Effect.fnUntraced(function* (searchText: string, now: Date) {
            const needle = searchText.toLowerCase();
            const statuses = yield* budgetStatusQuery.active(now);
            const exact = statuses.filter(status => status.budget.name.toLowerCase() === needle);

            return isNotEmptyArray(exact) ? exact : statuses.filter(status => status.budget.name.toLowerCase().includes(needle));
        });

        return makeFinanceToolDefinition(
            FinanceChatToolEnum.BUDGET_STATUS,
            FINANCE_TOOL_DESCRIPTION[FinanceChatToolEnum.BUDGET_STATUS],
            argumentsSchema,
            Effect.fn('BudgetStatusTool.run')(function* (args: typeof argumentsSchema.Type) {
                const context = yield* toolContextService.load();
                const searchText = args.budget?.trim();
                const namedStatuses = isNotEmptyString(searchText) ? yield* findByName(searchText, context.now) : [];
                const isUnmatchedName = isNotEmptyString(searchText) && isEmptyArray(namedStatuses);
                const statuses = isNotEmptyArray(namedStatuses) ? namedStatuses : yield* findMain(context.now);

                if (isEmptyArray(statuses)) {
                    return noBudgetResult;
                }

                if (statuses.length > 1) {
                    return buildUnresolvedNameResult(statuses.slice(0, maxCandidates).map(status => status.budget.name));
                }

                const [{ budget, window, symbol, projection }] = statuses;
                const { overall } = projection;
                const format = (amount: number) => context.formatAmount(amount, symbol);
                const result: FinanceToolResultInterface = {
                    summary: [
                        { key: 'budget', value: budget.name },
                        { key: 'limit', value: format(overall.limit) },
                        { key: 'spent', value: format(overall.spent) },
                        { key: 'upcoming', value: format(overall.upcoming) },
                        { key: 'left', value: format(overall.free) },
                        { key: 'can_spend_per_day', value: format(overall.safePerDay) },
                        ...(overall.status === BudgetPaceStatusEnum.TOO_EARLY
                            ? []
                            : [{ key: 'pace', value: overall.status.toLowerCase() }]),
                        { key: 'days_left', value: String(projection.daysLeft) },
                        ...(isDefined(overall.projectedOver) ? [{ key: 'projected_over', value: format(overall.projectedOver) }] : [])
                    ],
                    rows: [],
                    resolvedPeriod: formatFinancePeriodLabel(window.periodStart, getInclusiveEnd(window.nextPeriodStart)),
                    periods: [{ from: window.periodStart, to: getInclusiveEnd(window.nextPeriodStart) }],
                    resolvedNames: [budget.name],
                    note: isUnmatchedName ? FINANCE_TOOL_NOTE.UNMATCHED_BUDGET : null
                };

                return result;
            })
        );
    })
}) {
    static readonly layer = Layer.effect(BudgetStatusTool, BudgetStatusTool.make).pipe(Layer.provide(FinanceToolContextService.layer));
}
