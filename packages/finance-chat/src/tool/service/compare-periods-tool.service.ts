import { DEFAULT_TRANSACTION_FILTER, SpendingKindEnum } from '@budgie/contracts';
import { addDays } from 'date-fns/addDays';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import { differenceInCalendarMonths } from 'date-fns/differenceInCalendarMonths';
import { endOfDay } from 'date-fns/endOfDay';
import { isAfter } from 'date-fns/isAfter';
import { min } from 'date-fns/min';
import { parseISO } from 'date-fns/parseISO';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyArray, isPositiveNumber, isString } from '@rnw-community/shared';

import { FinanceInsightRequest } from '../../engine/constant/finance-insight-request.constant';
import { FinancePeriodSchema } from '../../engine/constant/finance-period-schema.constant';
import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { FinanceInsightKindEnum } from '../../engine/enum/finance-insight-kind.enum';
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
import { makeFinanceInsight } from '../utils/make-finance-insight.util';
import { resolveFinancePeriod } from '../utils/resolve-finance-period.util';

import { FinanceNameResolverService } from './finance-name-resolver.service';
import { FinanceToolContextService } from './finance-tool-context.service';

import type { FinancePeriod } from '../../engine/constant/finance-period-schema.constant';
import type { FinanceInsightRequestType } from '../../engine/interface/finance-insight-request.type';
import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';
import type { FinanceMoverInterface } from '../interface/finance-mover.interface';
import type { FinanceToolContextInterface } from '../interface/finance-tool-context.interface';
import type { SpendingGroupInterface, SpendingTotalsInterface } from '@budgie/contracts';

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

        const alignPeriod = (period: ReturnType<typeof resolveToDate>, other: ReturnType<typeof resolveToDate>, keepIncomplete = false) => {
            const { from } = period;
            const shouldAlign = keepIncomplete ? !period.incomplete && other.incomplete : period.incomplete || other.incomplete;
            const align = isDefined(period.unit) && period.unit === other.unit && shouldAlign;
            const to = align ? min([period.to, endOfDay(addDays(from, differenceInCalendarDays(other.to, other.from)))]) : period.to;

            return { from, to, label: formatFinancePeriodLabel(from, to) };
        };

        const savingsSummary = (
            { text, money }: ReturnType<typeof makeFinanceInsight>,
            actual: SpendingTotalsInterface,
            prior: SpendingTotalsInterface,
            samePointLastMonth: boolean
        ) => {
            const income = actual.income - prior.income;
            const expense = actual.expense - prior.expense;
            const hasDeficit = actual.income < actual.expense || prior.income < prior.expense;
            const describe = (change: number, more: string, less: string, unchanged: string) => {
                if (change === 0) {
                    return unchanged;
                }

                return isPositiveNumber(change) ? more : less;
            };
            const delta = income - expense;
            const amount = money(Math.abs(delta));
            const earned = money(Math.abs(income));
            const spent = money(Math.abs(expense));
            const comparison = samePointLastMonth
                ? text(
                      hasDeficit || delta === 0 ? ' compared with the same period last month' : ' than at this point last month',
                      ' порівняно з тим самим періодом минулого місяця',
                      ' im Vergleich zum gleichen Zeitraum im Vormonat',
                      ' par rapport à la même période du mois dernier',
                      ' respecto al mismo periodo del mes pasado'
                  )
                : '';
            const headline = text(
                describe(
                    delta,
                    hasDeficit ? `Net savings rose by ${amount}` : `You saved ${amount} more`,
                    hasDeficit ? `Net savings fell by ${amount}` : `You saved ${amount} less`,
                    'Net savings stayed the same'
                ),
                describe(delta, `Заощадження зросли на ${amount}`, `Заощадження зменшилися на ${amount}`, 'Заощадження не змінилися'),
                describe(
                    delta,
                    `Deine Ersparnisse stiegen um ${amount}`,
                    `Deine Ersparnisse sanken um ${amount}`,
                    'Deine Ersparnisse blieben gleich'
                ),
                describe(
                    delta,
                    `Votre épargne a augmenté de ${amount}`,
                    `Votre épargne a baissé de ${amount}`,
                    'Votre épargne est restée stable'
                ),
                describe(delta, `Tu ahorro aumentó en ${amount}`, `Tu ahorro disminuyó en ${amount}`, 'Tu ahorro no cambió')
            );
            if (income === 0 && expense === 0) {
                const unchanged = text(
                    'Net savings, income and spending were unchanged',
                    'Заощадження, доходи й витрати не змінилися',
                    'Ersparnisse, Einnahmen und Ausgaben blieben gleich',
                    'Votre épargne, vos revenus et vos dépenses sont restés stables',
                    'Tu ahorro, tus ingresos y tus gastos no cambiaron'
                );

                return `${unchanged}${comparison}.`;
            }

            const earnings = text(
                describe(income, `Income rose by ${earned}`, `Income fell by ${earned}`, 'Income was unchanged'),
                describe(income, `Доходи зросли на ${earned}`, `Доходи зменшилися на ${earned}`, 'Доходи не змінилися'),
                describe(income, `Die Einnahmen stiegen um ${earned}`, `Die Einnahmen sanken um ${earned}`, 'Die Einnahmen blieben gleich'),
                describe(
                    income,
                    `Vos revenus ont augmenté de ${earned}`,
                    `Vos revenus ont baissé de ${earned}`,
                    'Vos revenus sont restés stables'
                ),
                describe(
                    income,
                    `Tus ingresos aumentaron en ${earned}`,
                    `Tus ingresos disminuyeron en ${earned}`,
                    'Tus ingresos no cambiaron'
                )
            );
            const spending = text(
                describe(expense, `spending rose by ${spent}`, `spending fell by ${spent}`, 'spending was unchanged'),
                describe(expense, `витрати зросли на ${spent}`, `витрати зменшилися на ${spent}`, 'витрати не змінилися'),
                describe(expense, `die Ausgaben stiegen um ${spent}`, `die Ausgaben sanken um ${spent}`, 'die Ausgaben blieben gleich'),
                describe(
                    expense,
                    `vos dépenses ont augmenté de ${spent}`,
                    `vos dépenses ont baissé de ${spent}`,
                    'vos dépenses sont restées stables'
                ),
                describe(expense, `tus gastos aumentaron en ${spent}`, `tus gastos disminuyeron en ${spent}`, 'tus gastos no cambiaron')
            );

            return `${headline}${comparison}. ${earnings}${text(' and ', ', а ', ' und ', ' et ', ' y ')}${spending}.`;
        };

        const buildSavingsVisual = (
            context: FinanceToolContextInterface,
            insight: ReturnType<typeof makeFinanceInsight>,
            periods: readonly [{ readonly from: Date; readonly to: Date }, { readonly from: Date; readonly to: Date }],
            totals: readonly [SpendingTotalsInterface, SpendingTotalsInterface, string | null]
        ) => {
            const [current, previous] = periods;
            const [actual, prior, lengthNote] = totals;
            const { text, labels, range } = insight;
            const currentNet = actual.income - actual.expense;
            const priorNet = prior.income - prior.expense;
            const heading = `${labels.saved} · ${context.currencyCode}`;
            const savingsChange = text(
                'Change in savings',
                'Зміна заощаджень',
                'Änderung der Ersparnisse',
                'Variation de l’épargne',
                'Cambio en el ahorro'
            );
            const incomeChange = text(
                'Change in income',
                'Зміна доходів',
                'Änderung der Einnahmen',
                'Variation des revenus',
                'Cambio en los ingresos'
            );
            const spendingChange = text(
                'Change in spending',
                'Зміна витрат',
                'Änderung der Ausgaben',
                'Variation des dépenses',
                'Cambio en los gastos'
            );

            return insight.table(isDefined(lengthNote) ? `${heading}\n${lengthNote}` : heading, [
                insight.row(range(current), currentNet),
                insight.row(range(previous), priorNet),
                insight.row(savingsChange, currentNet - priorNet, true),
                insight.row(incomeChange, actual.income - prior.income, true),
                insight.row(spendingChange, actual.expense - prior.expense, true)
            ]);
        };

        const appendSavingsMovers = (
            lines: string[],
            context: FinanceToolContextInterface,
            insight: ReturnType<typeof makeFinanceInsight>,
            movers: readonly FinanceMoverInterface[]
        ) => {
            if (!isNotEmptyArray(movers)) {
                return;
            }

            lines.push(
                '',
                insight.text(
                    'Largest spending changes by category',
                    'Найбільші зміни витрат за категоріями',
                    'Größte Ausgabenänderungen nach Kategorie',
                    'Principales variations des dépenses par catégorie',
                    'Mayores cambios en los gastos por categoría'
                )
            );

            for (const mover of movers) {
                const title = insight.title(mover.title ?? '') || FINANCE_TOOL_UNTITLED[FinanceGroupByEnum.CATEGORY][context.language];

                lines.push(`${title} · ${insight.signed(mover.current - mover.previous)}`);
            }
        };

        const explainSavings = Effect.fnUntraced(function* (
            context: FinanceToolContextInterface,
            request: FinanceInsightRequestType,
            args: typeof argumentsSchema.Type,
            [first, second]: readonly [ReturnType<typeof resolveToDate>, ReturnType<typeof resolveToDate>]
        ) {
            const insight = makeFinanceInsight(context, request);
            const { asOf, text, labels, range } = insight;

            if (
                !insight.sameDay ||
                (request.kind !== FinanceInsightKindEnum.CHANGE && request.kind !== FinanceInsightKindEnum.NOTABLE) ||
                isDefined(args.filter) ||
                args.kind === SpendingKindEnum.INCOME ||
                [first, second].some(period => period.unit !== FinancePeriodEnum.THIS_MONTH || period.to > asOf) ||
                first.from.getTime() === second.from.getTime()
            ) {
                return insight.clarify;
            }

            const current = alignPeriod(first, second, true);
            const previous = alignPeriod(second, first, true);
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

                const inactive = [current, previous].filter((_, index) => ![actual, prior][index].hasActivity);

                return insight.notice('NO_COMPARISON', [missing, ...inactive.map(range)].join('\n'), {
                    missing: inactive.map(period => [formatFinanceDay(period.from), formatFinanceDay(period.to)])
                });
            }

            const expenseGroups = (selection: typeof filters) =>
                spendingQuery.byCategory(SpendingKindEnum.EXPENSE, selection, context.instrumentId, context.language);
            const currentGroups = yield* expenseGroups(filters);
            const previousGroups = yield* expenseGroups(priorFilters);
            const purchase =
                request.kind === FinanceInsightKindEnum.NOTABLE
                    ? yield* spendingQuery.largestPurchase(filters, context.instrumentId)
                    : null;

            if (isDefined(purchase) && !purchase.isValued) {
                return insight.incomplete;
            }

            const unequal = differenceInCalendarDays(current.to, current.from) !== differenceInCalendarDays(previous.to, previous.from);
            const samePointLastMonth = first.incomplete && !unequal && differenceInCalendarMonths(current.from, previous.from) === 1;
            const lines = [
                savingsSummary(insight, actual, prior, samePointLastMonth),
                '',
                labels.saved,
                `${range(current)} · ${insight.money(actual.income - actual.expense)}`,
                `${range(previous)} · ${insight.money(prior.income - prior.expense)}`
            ];

            const lengthNote = text(
                'The periods cover different numbers of days.',
                'Періоди мають різну кількість днів.',
                'Die Zeiträume sind unterschiedlich lang.',
                'Les périodes ne comptent pas le même nombre de jours.',
                'Los periodos tienen distinta duración.'
            );

            if (unequal) {
                lines.push(lengthNote);
            }

            const movers = buildMovers(currentGroups, previousGroups);
            appendSavingsMovers(lines, context, insight, movers);

            if (isDefined(purchase)) {
                const included = text(
                    'included in spending',
                    'уже у витратах',
                    'in den Ausgaben enthalten',
                    'déjà inclus dans les dépenses',
                    'ya incluida en los gastos'
                );
                const title = insight.title(purchase.title) || FINANCE_TOOL_UNTITLED[FinanceGroupByEnum.MERCHANT][context.language];

                lines.push(
                    `${labels.largest} (${included})\n${insight.formatDay(purchase.operatedAt)} · ${title} · ${insight.money(purchase.amount)}`
                );
            }

            const answer = insight.answer(lines.join('\n'), [current, previous], {
                savings: actual.income - actual.expense,
                previousSavings: prior.income - prior.expense,
                incomeChange: actual.income - prior.income,
                spendingChange: actual.expense - prior.expense,
                samePointLastMonth,
                unequal,
                movers: movers.map(mover => ({
                    category: mover.title ?? FINANCE_TOOL_UNTITLED[FinanceGroupByEnum.CATEGORY][context.language],
                    change: mover.current - mover.previous
                })),
                ...(isDefined(purchase) && {
                    purchase: {
                        date: formatFinanceDay(purchase.operatedAt),
                        title: purchase.title.trim() || FINANCE_TOOL_UNTITLED[FinanceGroupByEnum.MERCHANT][context.language],
                        amount: purchase.amount
                    }
                })
            });

            return request.kind === FinanceInsightKindEnum.CHANGE
                ? {
                      ...answer,
                      visual: buildSavingsVisual(context, insight, [current, previous], [actual, prior, unequal ? lengthNote : null])
                  }
                : answer;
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
