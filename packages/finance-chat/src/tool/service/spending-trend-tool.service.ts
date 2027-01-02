import { DEFAULT_TRANSACTION_FILTER } from '@budgie/contracts';
import { endOfMonth } from 'date-fns/endOfMonth';
import { format } from 'date-fns/format';
import { min } from 'date-fns/min';
import { startOfMonth } from 'date-fns/startOfMonth';
import { subMonths } from 'date-fns/subMonths';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined, isEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { FinanceInsightRequest } from '../../engine/constant/finance-insight-request.constant';
import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { FinanceChatVisualKindEnum } from '../../engine/enum/finance-chat-visual-kind.enum';
import { FinanceInsightKindEnum } from '../../engine/enum/finance-insight-kind.enum';
import { makeFinanceToolDefinition } from '../../engine/utils/make-finance-tool-definition.util';
import { FinanceSpendingQuery } from '../../query/service/finance-spending-query.service';
import { FINANCE_TOOL_ARGUMENT, FINANCE_TOOL_DESCRIPTION, FINANCE_TOOL_NOTE } from '../constant/finance-tool-text.constant';
import { UNVALUED_ACCOUNTS_RESULT } from '../constant/unvalued-accounts-result.constant';
import { buildUnmatchedFilterResult } from '../utils/build-unmatched-filter-result.util';
import { formatFinanceDay } from '../utils/format-finance-day.util';
import { formatFinancePeriodLabel } from '../utils/format-finance-period-label.util';
import { makeFinanceInsight } from '../utils/make-finance-insight.util';

import { FinanceNameResolverService } from './finance-name-resolver.service';
import { FinanceToolContextService } from './finance-tool-context.service';

import type { FinanceInsightRequestType } from '../../engine/interface/finance-insight-request.type';
import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';
import type { FinanceToolContextInterface } from '../interface/finance-tool-context.interface';
import type { Db, DbError, TransactionFilterInterface } from '@budgie/contracts';

export class SpendingTrendTool extends Context.Service<SpendingTrendTool>()('@budgie/finance-chat/SpendingTrendTool', {
    make: Effect.gen(function* () {
        const spendingQuery = yield* FinanceSpendingQuery;
        const toolContextService = yield* FinanceToolContextService;
        const nameResolverService = yield* FinanceNameResolverService;
        const monthCount = 6;
        const argumentsSchema = Schema.Struct({
            filter: Schema.optionalKey(Schema.String.annotate({ description: FINANCE_TOOL_ARGUMENT.TREND_FILTER }))
        });

        const average = (values: readonly number[]): number =>
            isEmptyArray(values) ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;

        const history = Effect.fnUntraced(function* (
            context: FinanceToolContextInterface,
            request: FinanceInsightRequestType,
            args: typeof argumentsSchema.Type,
            calendar: readonly Date[]
        ): Effect.fn.Return<FinanceToolResultInterface, DbError, Db> {
            const insight = makeFinanceInsight(context, request);

            if (!insight.sameDay || request.kind !== FinanceInsightKindEnum.HISTORY || isDefined(args.filter)) {
                return insight.clarify;
            }

            const { asOf, text } = insight;
            const months = yield* Effect.forEach(calendar, month => {
                const date = { from: month, to: min([endOfMonth(month), asOf]) };

                return spendingQuery
                    .checkedTotals({ ...DEFAULT_TRANSACTION_FILTER, date, asOf }, context.instrumentId)
                    .pipe(Effect.map(totals => ({ month, totals })));
            });

            if (months.some(({ totals }) => !totals.incomeComplete || !totals.expenseComplete)) {
                return insight.incomplete;
            }

            const monthFormat = new Intl.DateTimeFormat(context.language, { month: 'long', year: 'numeric' });
            const monthToDate = text('month to date', 'від початку місяця', 'bisher im Monat', 'mois en cours', 'mes hasta la fecha');
            const missing = text(
                'No activity recorded',
                'Немає записів',
                'Keine Aktivität erfasst',
                'Aucune activité enregistrée',
                'Sin actividad registrada'
            );
            const period = { from: calendar[0], to: asOf };
            const heading = text(
                'Actual savings (income minus spending)',
                'Фактичні заощадження (доходи мінус витрати)',
                'Tatsächliche Ersparnisse (Einnahmen minus Ausgaben)',
                'Épargne réelle (revenus moins dépenses)',
                'Ahorro real (ingresos menos gastos)'
            );
            const exclusion = text(
                'Excludes the hypothetical cut.',
                'Без урахування гіпотетичного скорочення витрат.',
                'Die hypothetische Kürzung ist nicht eingerechnet.',
                'La réduction hypothétique est exclue.',
                'Se excluye el recorte hipotético.'
            );
            const summary = `${heading}\n${insight.range(period)} · ${context.currencyCode}${request.afterCut === true ? `\n${exclusion}` : ''}`;
            const lines = [summary];
            const points = months.flatMap(({ month, totals }) => {
                const partial = endOfMonth(month) > asOf;
                const label = partial ? `${monthFormat.format(month)} (${monthToDate})` : monthFormat.format(month);

                if (!totals.hasActivity) {
                    lines.push(`${label} · ${missing}`);

                    return [];
                }

                const amount = totals.income - totals.expense;
                const formatted = insight.money(amount);

                lines.push(`${label} · ${formatted}`);

                return [{ date: formatFinanceDay(month), amount, label, formatted, partial }];
            });
            const answer = lines.join('\n');

            if (isEmptyArray(points)) {
                return insight.notice('NO_HISTORY', answer, { afterCut: request.afterCut === true });
            }

            return {
                ...insight.answer(answer, [period], {
                    afterCut: request.afterCut === true,
                    history: points.map(({ date, amount, partial }) => ({ date, amount, partial }))
                }),
                visual:
                    points.length === monthCount
                        ? { kind: FinanceChatVisualKindEnum.SAVINGS, symbol: context.symbol, summary, points }
                        : null
            };
        });

        return makeFinanceToolDefinition(
            FinanceChatToolEnum.SPENDING_TREND,
            FINANCE_TOOL_DESCRIPTION[FinanceChatToolEnum.SPENDING_TREND],
            argumentsSchema,
            Effect.fn('SpendingTrendTool.run')(function* (args: typeof argumentsSchema.Type) {
                const context = yield* toolContextService.load();
                const currentMonth = startOfMonth(context.now);
                const calendar = Array.from({ length: monthCount }, (_, index) => subMonths(currentMonth, monthCount - 1 - index));
                const request = yield* FinanceInsightRequest;

                if (isDefined(request)) {
                    return yield* history(context, request, args, calendar);
                }

                const from = subMonths(currentMonth, monthCount - 1);
                const to = endOfMonth(currentMonth);
                const period = { from, to, label: formatFinancePeriodLabel(from, to) };
                const outcome = yield* nameResolverService.resolveFilters(
                    args.filter ?? null,
                    { ...DEFAULT_TRANSACTION_FILTER, date: { from, to } },
                    context.language
                );

                if (!outcome.isResolved) {
                    return { ...outcome.result, resolvedPeriod: period.label, periods: [{ from, to }] };
                }

                if (isDefined(outcome.unmatchedName)) {
                    return buildUnmatchedFilterResult(period);
                }

                const isWholeSpending = !isDefined(outcome.name);
                const loadMonths = (calendarMonths: readonly Date[], filters: TransactionFilterInterface, showIncome: boolean) =>
                    Effect.forEach(
                        calendarMonths,
                        month =>
                            spendingQuery
                                .checkedTotals({ ...filters, date: { from: month, to: endOfMonth(month) } }, context.instrumentId)
                                .pipe(
                                    Effect.map(({ expense, income, expenseComplete, incomeComplete }) => ({
                                        complete: expenseComplete && (!showIncome || incomeComplete),
                                        month: format(month, 'yyyy-MM'),
                                        expense,
                                        income: showIncome ? income : 0
                                    }))
                                ),
                        { concurrency: 'unbounded' }
                    );
                const tracked = yield* loadMonths(calendar, DEFAULT_TRANSACTION_FILTER, true);
                const firstUsedIndex = tracked.findIndex(({ income, expense, complete }) => !complete || income !== 0 || expense !== 0);
                const start = firstUsedIndex === -1 ? calendar.length : firstUsedIndex;
                const actualFrom = calendar.at(start) ?? from;
                const selected = isWholeSpending ? tracked.slice(start) : yield* loadMonths(calendar.slice(start), outcome.filters, false);

                if (selected.some(row => !row.complete)) {
                    return UNVALUED_ACCOUNTS_RESULT;
                }

                const months = selected.map(({ month, income, expense }) => ({ month, income, expense }));
                const fullMonths = months.slice(0, -1);
                const peak = [...fullMonths].sort((first, second) => second.expense - first.expense).at(0);
                const averageSpent = average(fullMonths.map(month => month.expense));
                const averageIncome = average(fullMonths.map(month => month.income));
                const averageSaved = averageIncome - averageSpent;
                const result: FinanceToolResultInterface = {
                    summary: isDefined(peak)
                        ? [
                              { key: 'average_spent_per_month', value: context.formatAmount(averageSpent) },
                              { key: 'peak_month', value: peak.month },
                              { key: 'peak_spent', value: context.formatAmount(peak.expense) },
                              ...(isWholeSpending
                                  ? [
                                        { key: 'average_income_per_month', value: context.formatAmount(averageIncome) },
                                        { key: 'average_left_over_per_month', value: context.formatAmount(averageSaved) }
                                    ]
                                  : []),
                              ...(isWholeSpending && isPositiveNumber(averageIncome)
                                  ? [{ key: 'left_over_share', value: `${Math.round((averageSaved / averageIncome) * 100)}% of income` }]
                                  : [])
                          ]
                        : [],
                    rows: [...months].reverse().map(({ month, expense }) => [
                        { key: 'month', value: month },
                        { key: 'spent', value: context.formatAmount(expense) }
                    ]),
                    resolvedPeriod: formatFinancePeriodLabel(actualFrom, to),
                    periods: [{ from: actualFrom, to }],
                    resolvedNames: [outcome.name].filter(isDefined),
                    note: isEmptyArray(months) ? FINANCE_TOOL_NOTE.NO_DATA : null,
                    visual: isEmptyArray(fullMonths)
                        ? null
                        : {
                              kind: FinanceChatVisualKindEnum.MONTHS,
                              symbol: context.symbol,
                              showIncome: isWholeSpending,
                              months,
                              average: averageSpent
                          }
                };

                return result;
            })
        );
    })
}) {
    static readonly layer = Layer.effect(SpendingTrendTool, SpendingTrendTool.make).pipe(
        Layer.provide([FinanceToolContextService.layer, FinanceNameResolverService.layer])
    );
}
