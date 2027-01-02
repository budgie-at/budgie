import { LanguageEnum, SpendingKindEnum } from '@budgie/contracts';
import { addDays } from 'date-fns/addDays';
import { isValid } from 'date-fns/isValid';
import { parseISO } from 'date-fns/parseISO';

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { FINANCE_TOOL_PERIOD_VERSUS } from '../../tool/constant/finance-tool-text.constant';
import { FINANCE_UPCOMING_DAYS } from '../../tool/constant/finance-upcoming-days.constant';
import { FinanceGroupByEnum } from '../../tool/enum/finance-group-by.enum';
import { formatFinanceDay } from '../../tool/utils/format-finance-day.util';
import { formatFinancePeriodLabel } from '../../tool/utils/format-finance-period-label.util';
import { formatFinanceRange } from '../../tool/utils/format-finance-range.util';
import { FINANCE_TABLE_CLARIFICATION } from '../constant/finance-table-clarification.constant';
import { FinanceChatEventEnum } from '../enum/finance-chat-event.enum';
import { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import { FinanceChatVisualKindEnum } from '../enum/finance-chat-visual-kind.enum';
import { FinanceInsightKindEnum } from '../enum/finance-insight-kind.enum';

import type { FinanceChatAskInterface } from '../interface/finance-chat-ask.interface';
import type { FinanceChatEvent } from '../interface/finance-chat-event.type';
import type { FinanceChatSourceInterface } from '../interface/finance-chat-source.interface';

const LABELS = {
    [LanguageEnum.EN]: {
        budget: 'Budget',
        categoryBudget: 'Category budget',
        bills: 'Bills due in the next 14 days',
        monthly: 'Monthly spending',
        monthlyBoth: 'Monthly income and spending',
        breakdown: 'Breakdown',
        category: 'Spending by category',
        merchant: 'Spending by merchant',
        categoryIncome: 'Income by category',
        merchantIncome: 'Income by merchant'
    },
    [LanguageEnum.UK]: {
        budget: 'Бюджет',
        categoryBudget: 'Бюджет категорії',
        bills: 'Рахунки на найближчі 14 днів',
        monthly: 'Витрати за місяцями',
        monthlyBoth: 'Доходи й витрати за місяцями',
        breakdown: 'Розподіл',
        category: 'Витрати за категоріями',
        merchant: 'Витрати за продавцями',
        categoryIncome: 'Доходи за категоріями',
        merchantIncome: 'Доходи за продавцями'
    },
    [LanguageEnum.DE]: {
        budget: 'Budget',
        categoryBudget: 'Kategoriebudget',
        bills: 'Fällige Rechnungen der nächsten 14 Tage',
        monthly: 'Monatliche Ausgaben',
        monthlyBoth: 'Monatliche Einnahmen und Ausgaben',
        breakdown: 'Aufschlüsselung',
        category: 'Ausgaben nach Kategorie',
        merchant: 'Ausgaben nach Händler',
        categoryIncome: 'Einnahmen nach Kategorie',
        merchantIncome: 'Einnahmen nach Händler'
    },
    [LanguageEnum.FR]: {
        budget: 'Budget',
        categoryBudget: 'Budget de la catégorie',
        bills: 'Factures à régler dans les 14 prochains jours',
        monthly: 'Dépenses par mois',
        monthlyBoth: 'Revenus et dépenses par mois',
        breakdown: 'Répartition',
        category: 'Dépenses par catégorie',
        merchant: 'Dépenses par commerce',
        categoryIncome: 'Revenus par catégorie',
        merchantIncome: 'Revenus par commerce'
    },
    [LanguageEnum.ES]: {
        budget: 'Presupuesto',
        categoryBudget: 'Presupuesto de la categoría',
        bills: 'Facturas de los próximos 14 días',
        monthly: 'Gastos por mes',
        monthlyBoth: 'Ingresos y gastos por mes',
        breakdown: 'Desglose',
        category: 'Gastos por categoría',
        merchant: 'Gastos por comercio',
        categoryIncome: 'Ingresos por categoría',
        merchantIncome: 'Ingresos por comercio'
    }
} satisfies Record<LanguageEnum, Record<string, string>>;

const insightTable = (source: FinanceChatSourceInterface, today: string, currency: string) => {
    const { insightScope, insightKind, tool, visual, periods } = source;
    const change = insightKind === FinanceInsightKindEnum.CHANGE && tool === FinanceChatToolEnum.COMPARE_PERIODS;
    const cut = insightKind === FinanceInsightKindEnum.CUT && tool === FinanceChatToolEnum.SPENDING_SUMMARY;

    if (
        (!change && !cut) ||
        !isDefined(insightScope) ||
        insightScope.kind !== insightKind ||
        visual?.kind !== FinanceChatVisualKindEnum.AMOUNTS ||
        visual.currencyCode !== currency ||
        periods.length !== (change ? 2 : 1) ||
        visual.rows.length !== (change ? 5 : 4) ||
        !visual.rows.every(row => isNotEmptyString(row.formatted) && Number.isSafeInteger(row.amount))
    ) {
        return null;
    }

    const ranges: string[] = [];

    for (const { from, to } of periods) {
        if (!isDefined(from) || !isDefined(to) || !isValid(from) || !isValid(to) || from > to || formatFinanceDay(to) > today) {
            return null;
        }

        ranges.push(formatFinancePeriodLabel(from, to));
    }

    return ranges[0] === `${insightScope.from}..${insightScope.to}` &&
        ranges[0] !== ranges[1] &&
        ranges.join(FINANCE_TOOL_PERIOD_VERSUS) === source.resolvedPeriod
        ? visual.tableSummary
        : null;
};

const billsHeading = (
    visual: Extract<FinanceChatSourceInterface['visual'], { readonly kind: FinanceChatVisualKindEnum.AMOUNTS }>,
    language: LanguageEnum,
    { today, baseCurrency }: Pick<FinanceChatAskInterface, 'today' | 'baseCurrency'>
) => {
    const from = parseISO(today);
    const to = addDays(from, FINANCE_UPCOMING_DAYS - 1);

    return isValid(from) &&
        isNotEmptyArray(visual.rows) &&
        visual.rows.every(row => isDefined(row.dueDate) && row.dueDate >= from && row.dueDate <= to)
        ? `${LABELS[language].bills}\n${formatFinanceRange(language, { from, to })} · ${baseCurrency}`
        : null;
};

const validPeriod = (periods: FinanceChatSourceInterface['periods']) => {
    const period = periods.at(0);

    if (
        periods.length !== 1 ||
        !isDefined(period) ||
        !isDefined(period.from) ||
        !isDefined(period.to) ||
        !isValid(period.from) ||
        !isValid(period.to) ||
        period.from > period.to
    ) {
        return null;
    }

    return { from: period.from, to: period.to };
};

const amountsHeading = (source: FinanceChatSourceInterface, labels: (typeof LABELS)[LanguageEnum], range: string, baseCurrency: string) => {
    const { tool, visual } = source;

    if (visual?.kind !== FinanceChatVisualKindEnum.AMOUNTS || !isNotEmptyArray(visual.rows)) {
        return null;
    }

    if (tool === FinanceChatToolEnum.BUDGET_STATUS) {
        const title = source.resolvedNames.length > 1 ? labels.categoryBudget : labels.budget;

        return `${[title, ...source.resolvedNames].join(' · ')}\n${range} · ${visual.currencyCode ?? visual.symbol}`;
    }

    if (tool !== FinanceChatToolEnum.SPENDING_SUMMARY) {
        return null;
    }

    const income = source.spendingScope?.kind === SpendingKindEnum.INCOME;
    const groups = new Map<FinanceGroupByEnum, string>([
        [FinanceGroupByEnum.CATEGORY, income ? labels.categoryIncome : labels.category],
        [FinanceGroupByEnum.MERCHANT, income ? labels.merchantIncome : labels.merchant]
    ]);
    const title = isDefined(source.spendingScope) ? groups.get(source.spendingScope.groupBy) : null;

    return `${title ?? labels.breakdown}\n${range} · ${baseCurrency}`;
};

const periodHeading = (source: FinanceChatSourceInterface, language: LanguageEnum, baseCurrency: string) => {
    const period = validPeriod(source.periods);

    if (!isDefined(source.visual) || !isDefined(period)) {
        return null;
    }

    const labels = LABELS[language];
    const range = formatFinanceRange(language, period);

    if (source.visual.kind === FinanceChatVisualKindEnum.MONTHS) {
        return source.tool === FinanceChatToolEnum.SPENDING_TREND && isNotEmptyArray(source.visual.months)
            ? `${source.visual.showIncome ? labels.monthlyBoth : labels.monthly}\n${range} · ${baseCurrency}`
            : null;
    }

    return amountsHeading(source, labels, range, baseCurrency);
};

const heading = (
    source: FinanceChatSourceInterface,
    language: LanguageEnum,
    input: Pick<FinanceChatAskInterface, 'today' | 'baseCurrency'>
) => {
    const { tool, visual, insightKind } = source;

    if (!isDefined(visual) || !isNotEmptyString(visual.symbol)) {
        return null;
    }

    if (visual.kind === FinanceChatVisualKindEnum.SAVINGS) {
        return tool === FinanceChatToolEnum.SPENDING_TREND &&
            insightKind === FinanceInsightKindEnum.HISTORY &&
            isNotEmptyArray(visual.points)
            ? visual.summary
            : null;
    }

    if (visual.kind === FinanceChatVisualKindEnum.AMOUNTS && isDefined(visual.tableSummary)) {
        return insightTable(source, input.today, input.baseCurrency);
    }

    if (isDefined(insightKind) || isDefined(source.insightScope)) {
        return null;
    }

    return visual.kind === FinanceChatVisualKindEnum.AMOUNTS && tool === FinanceChatToolEnum.RECURRING_CHARGES
        ? billsHeading(visual, language, input)
        : periodHeading(source, language, input.baseCurrency);
};

export const formatFinanceTable = (
    source: FinanceChatSourceInterface | null | undefined,
    language: LanguageEnum,
    input: Pick<FinanceChatAskInterface, 'today' | 'baseCurrency' | 'baseCurrencySymbol'>
): FinanceChatEvent => {
    const invalid = { type: FinanceChatEventEnum.ANSWER_DONE, text: FINANCE_TABLE_CLARIFICATION[language], sources: [] } as const;

    if (
        !isDefined(source) ||
        (isDefined(source.insightScope) && source.insightScope.today !== input.today) ||
        (source.tool !== FinanceChatToolEnum.BUDGET_STATUS &&
            isNotEmptyString(input.baseCurrencySymbol) &&
            input.baseCurrencySymbol !== source.visual?.symbol)
    ) {
        return invalid;
    }

    const summary = heading(source, language, input);

    return isNotEmptyString(summary)
        ? { type: FinanceChatEventEnum.ANSWER_DONE, text: summary, sources: [{ ...source, table: true }] }
        : invalid;
};
