import { DEFAULT_TRANSACTION_FILTER, SpendingKindEnum } from '@budgie/contracts';
import { addDays } from 'date-fns/addDays';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import { endOfDay } from 'date-fns/endOfDay';
import { endOfMonth } from 'date-fns/endOfMonth';
import { min } from 'date-fns/min';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined, isPositiveNumber, isString } from '@rnw-community/shared';

import { FinancePeriodSchema } from '../../engine/constant/finance-period-schema.constant';
import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { FinancePeriodEnum } from '../../engine/enum/finance-period.enum';
import { makeFinanceToolDefinition } from '../../engine/utils/make-finance-tool-definition.util';
import { FinanceSpendingQuery } from '../../query/service/finance-spending-query.service';
import {
    FINANCE_TOOL_ARGUMENT,
    FINANCE_TOOL_DESCRIPTION,
    FINANCE_TOOL_PERIOD_VERSUS,
    FINANCE_TOOL_UNTITLED,
    FINANCE_TOOL_VALUE
} from '../constant/finance-tool-text.constant';
import { SpendingKindArgumentSchema } from '../constant/spending-kind-argument-schema.constant';
import { UNVALUED_ACCOUNTS_RESULT } from '../constant/unvalued-accounts-result.constant';
import { FinanceGroupByEnum } from '../enum/finance-group-by.enum';
import { buildUnmatchedFilterResult } from '../utils/build-unmatched-filter-result.util';
import { formatFinanceDay } from '../utils/format-finance-day.util';
import { formatFinancePeriodLabel } from '../utils/format-finance-period-label.util';
import { resolveFinancePeriod } from '../utils/resolve-finance-period.util';

import { FinanceNameResolverService } from './finance-name-resolver.service';
import { FinanceToolContextService } from './finance-tool-context.service';

import type { FinancePeriod } from '../../engine/constant/finance-period-schema.constant';
import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';
import type { FinanceMoverInterface } from '../interface/finance-mover.interface';
import type { SpendingGroupInterface } from '@budgie/contracts';

export class ComparePeriodsTool extends Context.Service<ComparePeriodsTool>()('@budgie/finance-chat/ComparePeriodsTool', {
    make: Effect.gen(function* () {
        const spendingQuery = yield* FinanceSpendingQuery;
        const toolContextService = yield* FinanceToolContextService;
        const nameResolverService = yield* FinanceNameResolverService;
        const moverLimit = 4;
        const percentFormat = new Intl.NumberFormat('en-US', { signDisplay: 'exceptZero', maximumFractionDigits: 0 });
        const argumentsSchema = Schema.Struct({
            period: FinancePeriodSchema,
            previousPeriod: FinancePeriodSchema,
            kind: SpendingKindArgumentSchema,
            filter: Schema.optionalKey(Schema.String.annotate({ description: FINANCE_TOOL_ARGUMENT.COMPARE_FILTER }))
        });

        const buildMovers = (currentGroups: readonly SpendingGroupInterface[], previousGroups: readonly SpendingGroupInterface[]) => {
            const moversByCategory = new Map<number | null, FinanceMoverInterface>();

            for (const group of currentGroups) {
                moversByCategory.set(group.id, { title: group.title, current: group.amount, previous: 0 });
            }

            for (const group of previousGroups) {
                const mover = moversByCategory.get(group.id);

                moversByCategory.set(group.id, {
                    title: mover?.title ?? group.title,
                    current: mover?.current ?? 0,
                    previous: group.amount
                });
            }

            return [...moversByCategory.values()]
                .filter(mover => mover.current !== mover.previous)
                .sort((first, second) => Math.abs(second.current - second.previous) - Math.abs(first.current - first.previous))
                .slice(0, moverLimit);
        };

        const formatChange = (current: number, previous: number, formatAmount: (amount: number) => string): string =>
            current === previous
                ? FINANCE_TOOL_VALUE.CHANGE_SAME
                : `${formatAmount(Math.abs(current - previous))} ${current < previous ? FINANCE_TOOL_VALUE.CHANGE_LESS : FINANCE_TOOL_VALUE.CHANGE_MORE}`;

        const resolveToDate = (period: FinancePeriod, now: Date) => {
            const resolved = resolveFinancePeriod(period, now);
            const to = resolved.isToDate ? min([resolved.to, endOfDay(now)]) : resolved.to;

            const calendarMonth = isString(period)
                ? period === FinancePeriodEnum.THIS_MONTH || period === FinancePeriodEnum.LAST_MONTH
                : 'from' in period && resolved.from.getDate() === 1 && period.to === formatFinanceDay(endOfMonth(resolved.from));

            return { ...resolved, to, calendarMonth, label: formatFinancePeriodLabel(resolved.from, to) };
        };

        const alignPeriod = (period: ReturnType<typeof resolveToDate>, other: ReturnType<typeof resolveToDate>) => {
            if (period.isToDate || !other.isToDate) {
                return period;
            }

            const matchedEnd = endOfDay(addDays(period.from, differenceInCalendarDays(other.to, other.from)));
            const to = min([period.to, matchedEnd]);

            return { ...period, to, label: formatFinancePeriodLabel(period.from, to) };
        };

        return makeFinanceToolDefinition(
            FinanceChatToolEnum.COMPARE_PERIODS,
            FINANCE_TOOL_DESCRIPTION[FinanceChatToolEnum.COMPARE_PERIODS],
            argumentsSchema,
            Effect.fn('ComparePeriodsTool.run')(function* (args: typeof argumentsSchema.Type) {
                const context = yield* toolContextService.load();
                const kind = args.kind ?? SpendingKindEnum.EXPENSE;
                const first = resolveToDate(args.period, context.now);
                const second = resolveToDate(args.previousPeriod, context.now);
                const matchingMonths = first.calendarMonth && second.calendarMonth;
                const matchingPresets =
                    (args.period === FinancePeriodEnum.THIS_WEEK && args.previousPeriod === FinancePeriodEnum.LAST_WEEK) ||
                    (args.period === FinancePeriodEnum.THIS_QUARTER && args.previousPeriod === FinancePeriodEnum.LAST_QUARTER) ||
                    (args.period === FinancePeriodEnum.THIS_YEAR && args.previousPeriod === FinancePeriodEnum.LAST_YEAR);
                const current = matchingMonths ? alignPeriod(first, second) : first;
                const previous = matchingMonths || matchingPresets ? alignPeriod(second, first) : second;
                const baseFilters = { ...DEFAULT_TRANSACTION_FILTER };
                const currentOutcome = yield* nameResolverService.resolveFilters(
                    args.filter ?? null,
                    { ...baseFilters, date: { from: current.from, to: current.to } },
                    context.language
                );

                if (!currentOutcome.isResolved) {
                    return { ...currentOutcome.result, resolvedPeriod: current.label, periods: [{ from: current.from, to: current.to }] };
                }

                if (isDefined(currentOutcome.unmatchedName)) {
                    return buildUnmatchedFilterResult(current);
                }

                const previousFilters = { ...currentOutcome.filters, date: { from: previous.from, to: previous.to } };
                const hasFilter = isDefined(currentOutcome.name);
                const [currentTotals, previousTotals, currentGroups, previousGroups] = yield* Effect.all(
                    [
                        spendingQuery.checkedTotals(currentOutcome.filters, context.instrumentId),
                        spendingQuery.checkedTotals(previousFilters, context.instrumentId),
                        spendingQuery.byCategory(kind, currentOutcome.filters, context.instrumentId, context.language),
                        spendingQuery.byCategory(kind, previousFilters, context.instrumentId, context.language)
                    ],
                    { concurrency: 'unbounded' }
                );
                const isExpense = kind === SpendingKindEnum.EXPENSE;
                const complete = isExpense
                    ? currentTotals.expenseComplete && previousTotals.expenseComplete
                    : currentTotals.incomeComplete && previousTotals.incomeComplete;

                if (!complete) {
                    return UNVALUED_ACCOUNTS_RESULT;
                }

                const currentAmount = isExpense ? currentTotals.expense : currentTotals.income;
                const previousAmount = isExpense ? previousTotals.expense : previousTotals.income;
                const delta = currentAmount - previousAmount;
                const percentText = isPositiveNumber(previousAmount)
                    ? `${percentFormat.format(Math.round((delta / previousAmount) * 100))}%`
                    : FINANCE_TOOL_VALUE.NO_PERCENT;
                const result: FinanceToolResultInterface = {
                    summary: [
                        { key: 'kind', value: kind.toLowerCase() },
                        { key: 'current', value: context.formatAmount(currentAmount) },
                        { key: 'previous', value: context.formatAmount(previousAmount) },
                        { key: 'change', value: formatChange(currentAmount, previousAmount, context.formatAmount) },
                        { key: 'change_percent', value: percentText }
                    ],
                    rows: hasFilter
                        ? []
                        : buildMovers(currentGroups, previousGroups).map(mover => [
                              {
                                  key: 'category',
                                  value: mover.title ?? FINANCE_TOOL_UNTITLED[FinanceGroupByEnum.CATEGORY][context.language]
                              },
                              { key: 'change', value: formatChange(mover.current, mover.previous, context.formatAmount) }
                          ]),
                    resolvedPeriod: [current.label, previous.label].join(FINANCE_TOOL_PERIOD_VERSUS),
                    periods: [
                        { from: current.from, to: current.to },
                        { from: previous.from, to: previous.to }
                    ],
                    resolvedNames: [currentOutcome.name].filter(isDefined),
                    note: null,
                    visual: null
                };

                return result;
            })
        );
    })
}) {
    static readonly layer = Layer.effect(ComparePeriodsTool, ComparePeriodsTool.make).pipe(
        Layer.provide([FinanceToolContextService.layer, FinanceNameResolverService.layer])
    );
}
