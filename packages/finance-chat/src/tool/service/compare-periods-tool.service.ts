import { DEFAULT_TRANSACTION_FILTER, SpendingKindEnum } from '@budgie/contracts';
import { addDays } from 'date-fns/addDays';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import { endOfDay } from 'date-fns/endOfDay';
import { isAfter } from 'date-fns/isAfter';
import { min } from 'date-fns/min';
import { parseISO } from 'date-fns/parseISO';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyArray, isPositiveNumber, isString } from '@rnw-community/shared';

import { FinancePeriodSchema } from '../../engine/constant/finance-period-schema.constant';
import { FinanceInsightRequest } from '../../engine/constant/finance-insight-request.constant';
import { FinanceInsightKindEnum } from '../../engine/enum/finance-insight-kind.enum';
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
import { makeFinanceInsight } from '../utils/make-finance-insight.util';
import { buildUnmatchedFilterResult } from '../utils/build-unmatched-filter-result.util';
import { formatFinancePeriodLabel } from '../utils/format-finance-period-label.util';
import { resolveFinancePeriod } from '../utils/resolve-finance-period.util';

import { FinanceNameResolverService } from './finance-name-resolver.service';
import { FinanceToolContextService } from './finance-tool-context.service';

import type { FinancePeriod } from '../../engine/constant/finance-period-schema.constant';
import type { FinanceInsightRequestType } from '../../engine/interface/finance-insight-request.type';
import type { FinanceToolContextInterface } from '../interface/finance-tool-context.interface';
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

        const calendarUnits = [
            FinancePeriodEnum.THIS_WEEK,
            FinancePeriodEnum.THIS_MONTH,
            FinancePeriodEnum.THIS_QUARTER,
            FinancePeriodEnum.THIS_YEAR
        ] as const;

        const resolveToDate = (period: FinancePeriod, now: Date) => {
            const resolved = resolveFinancePeriod(period, now);
            const to = resolved.isToDate ? min([resolved.to, endOfDay(now)]) : resolved.to;
            const requestedEnd = !isString(period) && 'to' in period ? endOfDay(parseISO(period.to)) : resolved.to;
            const unit =
                !isString(period) && 'days' in period
                    ? null
                    : calendarUnits.find(preset => {
                          const range = resolveFinancePeriod(preset, resolved.from);

                          return range.from.getTime() === resolved.from.getTime() && range.to.getTime() === requestedEnd.getTime();
                      });

            return { from: resolved.from, to, unit, incomplete: isAfter(requestedEnd, to) };
        };

        const alignPeriod = (period: ReturnType<typeof resolveToDate>, other: ReturnType<typeof resolveToDate>) => {
            const { from } = period;
            const align = isDefined(period.unit) && period.unit === other.unit && (period.incomplete || other.incomplete);
            const to = align ? min([period.to, endOfDay(addDays(from, differenceInCalendarDays(other.to, other.from)))]) : period.to;

            return { from, to, label: formatFinancePeriodLabel(from, to) };
        };

        const explainSavings = Effect.fnUntraced(function* (
            context: FinanceToolContextInterface,
            request: FinanceInsightRequestType,
            args: typeof argumentsSchema.Type,
            [current, second]: readonly [ReturnType<typeof resolveToDate>, ReturnType<typeof resolveToDate>]
        ) {
            const insight = makeFinanceInsight(context, request);
            const { asOf, text, signed, labels, range } = insight;

            if (
                !insight.sameDay ||
                (request.kind !== FinanceInsightKindEnum.CHANGE && request.kind !== FinanceInsightKindEnum.NOTABLE) ||
                isDefined(args.filter) || args.kind === SpendingKindEnum.INCOME ||
                [current, second].some(period => period.unit !== FinancePeriodEnum.THIS_MONTH || period.to > asOf) ||
                current.from.getTime() === second.from.getTime()
            ) {
                return insight.clarify;
            }

            const previous = alignPeriod(second, current);
            const filters = { ...DEFAULT_TRANSACTION_FILTER, date: { from: current.from, to: current.to }, asOf };
            const priorFilters = { ...filters, date: { from: previous.from, to: previous.to } };
            const actual = yield* spendingQuery.checkedTotals(filters, context.instrumentId);
            const prior = yield* spendingQuery.checkedTotals(priorFilters, context.instrumentId);

            if ([actual, prior].some(totals => !totals.incomeComplete || !totals.expenseComplete)) {
                return insight.incomplete;
            }

            if (!actual.hasActivity || !prior.hasActivity) {
                const missing = text(
                    'No comparison possible. No income or spending recorded',
                    'Порівняння неможливе. Немає записів про доходи чи витрати',
                    'Kein Vergleich möglich. Keine Einnahmen oder Ausgaben erfasst',
                    'Comparaison impossible. Aucun revenu ni dépense enregistrés',
                    'No se puede comparar. No hay ingresos ni gastos registrados'
                );

                return insight.notice([missing, ...(!actual.hasActivity ? [range(current)] : []), ...(!prior.hasActivity ? [range(previous)] : [])].join('\n'));
            }

            const expenseGroups = (selection: typeof filters) =>
                spendingQuery.byCategory(SpendingKindEnum.EXPENSE, selection, context.instrumentId, context.language);
            const currentGroups = yield* expenseGroups(filters);
            const previousGroups = yield* expenseGroups(priorFilters);
            const purchase = request.kind === FinanceInsightKindEnum.NOTABLE
                ? yield* spendingQuery.largestPurchase(filters, context.instrumentId)
                : null;

            if (isDefined(purchase) && !purchase.isValued) {
                return insight.incomplete;
            }

            const income = actual.income - prior.income;
            const expense = actual.expense - prior.expense;
            const delta = income - expense;
            const changed = isPositiveNumber(delta)
                ? text('Savings increased', 'Заощадження зросли', 'Ersparnisse gestiegen', 'Épargne en hausse', 'El ahorro aumentó')
                : text('Savings decreased', 'Заощадження зменшилися', 'Ersparnisse gesunken', 'Épargne en baisse', 'El ahorro disminuyó');
            const direction = delta === 0
                ? text('Savings stayed the same', 'Заощадження не змінилися', 'Ersparnisse unverändert', 'Épargne inchangée', 'El ahorro no cambió')
                : changed;
            const incomeChange = text(
                'Income change',
                'Зміна доходів',
                'Änderung der Einnahmen',
                'Variation des revenus',
                'Cambio en los ingresos'
            );
            const spendingChange = text(
                'Spending change',
                'Зміна витрат',
                'Änderung der Ausgaben',
                'Variation des dépenses',
                'Cambio en los gastos'
            );
            const lines = [
                `${direction} · ${signed(delta)}`,
                `${range(current)} · ${signed(actual.income - actual.expense)}`,
                `${range(previous)} · ${signed(prior.income - prior.expense)}`,
                `${incomeChange} · ${signed(income)}`,
                `${spendingChange} · ${signed(expense)}`
            ];

            if (differenceInCalendarDays(current.to, current.from) !== differenceInCalendarDays(previous.to, previous.from)) {
                lines.push(text(
                    'The periods cover different numbers of days.',
                    'Періоди мають різну кількість днів.',
                    'Die Zeiträume sind unterschiedlich lang.',
                    'Les périodes ne comptent pas le même nombre de jours.',
                    'Los periodos tienen distinta duración.'
                ));
            }

            const movers = buildMovers(currentGroups, previousGroups);

            if (isNotEmptyArray(movers)) {
                lines.push(text(
                    'Largest spending changes by category',
                    'Найбільші зміни витрат за категоріями',
                    'Größte Ausgabenänderungen nach Kategorie',
                    'Principales variations des dépenses par catégorie',
                    'Mayores cambios en los gastos por categoría'
                ));

                for (const mover of movers) {
                    const title = insight.title(mover.title ?? '') || FINANCE_TOOL_UNTITLED[FinanceGroupByEnum.CATEGORY][context.language];

                    lines.push(`${title} · ${signed(mover.current - mover.previous)}`);
                }
            }

            if (isDefined(purchase)) {
                const included = text('included in spending', 'уже у витратах', 'in den Ausgaben enthalten', 'déjà inclus dans les dépenses', 'ya incluida en los gastos');
                const title = insight.title(purchase.title) || FINANCE_TOOL_UNTITLED[FinanceGroupByEnum.MERCHANT][context.language];

                lines.push(`${labels.largest} (${included})\n${insight.formatDay(purchase.operatedAt)} · ${title} · ${insight.money(purchase.amount)}`);
            }

            return insight.answer(lines.join('\n'), [current, previous]);
        });

        return makeFinanceToolDefinition(
            FinanceChatToolEnum.COMPARE_PERIODS,
            FINANCE_TOOL_DESCRIPTION[FinanceChatToolEnum.COMPARE_PERIODS],
            argumentsSchema,
            Effect.fn('ComparePeriodsTool.run')(function* (args: typeof argumentsSchema.Type) {
                const context = yield* toolContextService.load();
                const kind = args.kind ?? SpendingKindEnum.EXPENSE;
                const first = resolveToDate(args.period, context.now);
                const second = resolveToDate(args.previousPeriod, context.now);
                const request = yield* FinanceInsightRequest;

                if (isDefined(request)) {
                    return yield* explainSavings(context, request, args, [first, second]);
                }

                const current = alignPeriod(first, second);
                const previous = alignPeriod(second, first);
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
