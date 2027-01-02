import { LanguageEnum, SpendingKindEnum } from '@budgie/contracts';

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { FinanceGroupByEnum } from '../../tool/enum/finance-group-by.enum';
import { formatFinanceDay } from '../../tool/utils/format-finance-day.util';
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
        budget: 'Budget', categoryBudget: 'Category budget', bills: 'Bills due in the next 14 days',
        monthly: 'Monthly spending', monthlyBoth: 'Monthly income and spending', future: 'Includes future-dated entries.',
        breakdown: 'Breakdown', category: 'Spending by category', merchant: 'Spending by merchant',
        categoryIncome: 'Income by category', merchantIncome: 'Income by merchant'
    },
    [LanguageEnum.UK]: {
        budget: 'Бюджет', categoryBudget: 'Бюджет категорії', bills: 'Рахунки на найближчі 14 днів',
        monthly: 'Витрати за місяцями', monthlyBoth: 'Доходи й витрати за місяцями', future: 'Враховано записи з майбутніми датами.',
        breakdown: 'Розподіл', category: 'Витрати за категоріями', merchant: 'Витрати за продавцями',
        categoryIncome: 'Доходи за категоріями', merchantIncome: 'Доходи за продавцями'
    },
    [LanguageEnum.DE]: {
        budget: 'Budget', categoryBudget: 'Kategoriebudget', bills: 'Fällige Rechnungen der nächsten 14 Tage',
        monthly: 'Monatliche Ausgaben', monthlyBoth: 'Monatliche Einnahmen und Ausgaben', future: 'Künftige Buchungen sind enthalten.',
        breakdown: 'Aufschlüsselung', category: 'Ausgaben nach Kategorie', merchant: 'Ausgaben nach Händler',
        categoryIncome: 'Einnahmen nach Kategorie', merchantIncome: 'Einnahmen nach Händler'
    },
    [LanguageEnum.FR]: {
        budget: 'Budget', categoryBudget: 'Budget de la catégorie', bills: 'Factures à régler dans les 14 prochains jours',
        monthly: 'Dépenses par mois', monthlyBoth: 'Revenus et dépenses par mois', future: 'Les opérations à venir sont incluses.',
        breakdown: 'Répartition', category: 'Dépenses par catégorie', merchant: 'Dépenses par commerce',
        categoryIncome: 'Revenus par catégorie', merchantIncome: 'Revenus par commerce'
    },
    [LanguageEnum.ES]: {
        budget: 'Presupuesto', categoryBudget: 'Presupuesto de la categoría', bills: 'Facturas de los próximos 14 días',
        monthly: 'Gastos por mes', monthlyBoth: 'Ingresos y gastos por mes', future: 'Incluye movimientos con fecha futura.',
        breakdown: 'Desglose', category: 'Gastos por categoría', merchant: 'Gastos por comercio',
        categoryIncome: 'Ingresos por categoría', merchantIncome: 'Ingresos por comercio'
    }
} satisfies Record<LanguageEnum, Record<string, string>>;

const heading = (
    source: FinanceChatSourceInterface,
    language: LanguageEnum,
    { today, baseCurrency }: Pick<FinanceChatAskInterface, 'today' | 'baseCurrency'>
) => {
    const { tool, visual, periods, insightKind } = source;
    const labels = LABELS[language];

    if (!isDefined(visual) || !isNotEmptyString(visual.symbol)) {
        return null;
    }

    if (visual.kind === FinanceChatVisualKindEnum.SAVINGS) {
        return tool === FinanceChatToolEnum.SPENDING_TREND && insightKind === FinanceInsightKindEnum.HISTORY && isNotEmptyArray(visual.points)
            ? visual.summary
            : null;
    }

    if (isDefined(insightKind)) {
        return null;
    }

    if (visual.kind === FinanceChatVisualKindEnum.AMOUNTS && tool === FinanceChatToolEnum.RECURRING_CHARGES) {
        return isNotEmptyArray(visual.rows) ? `${labels.bills} · ${baseCurrency}` : null;
    }

    const period = periods.at(0);

    if (periods.length !== 1 || !isDefined(period) || !isDefined(period.from) || !isDefined(period.to)) {
        return null;
    }

    const future = formatFinanceDay(period.to) > today ? `\n${labels.future}` : '';

    if (visual.kind === FinanceChatVisualKindEnum.MONTHS) {
        return tool === FinanceChatToolEnum.SPENDING_TREND && isNotEmptyArray(visual.months)
            ? `${visual.showIncome ? labels.monthlyBoth : labels.monthly} · ${baseCurrency}${future}`
            : null;
    }

    if (!isNotEmptyArray(visual.rows)) {
        return null;
    }

    if (tool === FinanceChatToolEnum.BUDGET_STATUS) {
        const title = source.resolvedNames.length > 1 ? labels.categoryBudget : labels.budget;

        return [title, ...source.resolvedNames, visual.currencyCode ?? visual.symbol].join(' · ');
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

    return `${title ?? labels.breakdown} · ${baseCurrency}${future}`;
};

export const formatFinanceTable = (
    source: FinanceChatSourceInterface | undefined,
    language: LanguageEnum,
    input: Pick<FinanceChatAskInterface, 'today' | 'baseCurrency' | 'baseCurrencySymbol'>
): FinanceChatEvent => {
    const invalid = { type: FinanceChatEventEnum.ANSWER_DONE, text: FINANCE_TABLE_CLARIFICATION[language], sources: [] } as const;

    if (!isDefined(source) || (isDefined(source.insightScope) && source.insightScope.today !== input.today) ||
        (source.tool !== FinanceChatToolEnum.BUDGET_STATUS && isNotEmptyString(input.baseCurrencySymbol) && input.baseCurrencySymbol !== source.visual?.symbol)) {
        return invalid;
    }

    const summary = heading(source, language, input);

    return isNotEmptyString(summary)
        ? { type: FinanceChatEventEnum.ANSWER_DONE, text: summary, sources: [{ ...source, table: true }] }
        : invalid;
};
