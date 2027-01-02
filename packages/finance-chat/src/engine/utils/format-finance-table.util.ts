import { LanguageEnum } from '@budgie/contracts';

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { FinanceGroupByEnum } from '../../tool/enum/finance-group-by.enum';
import { FINANCE_TABLE_CLARIFICATION } from '../constant/finance-table-clarification.constant';
import { FinanceChatEventEnum } from '../enum/finance-chat-event.enum';
import { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import { FinanceChatVisualKindEnum } from '../enum/finance-chat-visual-kind.enum';
import { FinanceInsightKindEnum } from '../enum/finance-insight-kind.enum';

import type { FinanceChatAskInterface } from '../interface/finance-chat-ask.interface';
import type { FinanceChatEvent } from '../interface/finance-chat-event.type';
import type { FinanceChatSourceInterface } from '../interface/finance-chat-source.interface';

const LABELS = {
    [LanguageEnum.EN]: { previous: 'From the previous answer', budget: 'Budget', budgetLimits: 'Budget total and categories with limits', bills: 'Bills due in the next 14 days', monthly: 'Monthly spending including future entries through month-end', breakdown: 'Breakdown', category: 'By category', merchant: 'By merchant' },
    [LanguageEnum.UK]: { previous: 'З попередньої відповіді', budget: 'Бюджет', budgetLimits: 'Загальний бюджет і категорії з лімітами', bills: 'Рахунки на найближчі 14 днів', monthly: 'Витрати за місяцями з майбутніми записами до кінця місяця', breakdown: 'Розподіл', category: 'За категоріями', merchant: 'За продавцями' },
    [LanguageEnum.DE]: { previous: 'Aus der vorherigen Antwort', budget: 'Budget', budgetLimits: 'Gesamtbudget und Kategorien mit Limits', bills: 'Fällige Rechnungen der nächsten 14 Tage', monthly: 'Monatliche Ausgaben inklusive künftiger Buchungen bis Monatsende', breakdown: 'Aufschlüsselung', category: 'Nach Kategorie', merchant: 'Nach Händler' },
    [LanguageEnum.FR]: { previous: 'D’après la réponse précédente', budget: 'Budget', budgetLimits: 'Budget total et catégories avec plafond', bills: 'Factures à régler dans les 14 prochains jours', monthly: 'Dépenses mensuelles, opérations futures incluses jusqu’à la fin du mois', breakdown: 'Répartition', category: 'Par catégorie', merchant: 'Par commerce' },
    [LanguageEnum.ES]: { previous: 'De la respuesta anterior', budget: 'Presupuesto', budgetLimits: 'Presupuesto total y categorías con límite', bills: 'Facturas de los próximos 14 días', monthly: 'Gastos mensuales con los movimientos futuros hasta fin de mes', breakdown: 'Desglose', category: 'Por categoría', merchant: 'Por comercio' }
} satisfies Record<LanguageEnum, Record<string, string>>;

const heading = (source: FinanceChatSourceInterface, language: LanguageEnum, currency: string) => {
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
        return isNotEmptyArray(visual.rows) ? `${labels.bills} · ${currency}` : null;
    }

    const period = periods.at(0);

    if (periods.length !== 1 || !isDefined(period) || !isDefined(period.from) || !isDefined(period.to)) {
        return null;
    }

    const dates = new Intl.DateTimeFormat(language, { year: 'numeric', month: 'short', day: 'numeric' });
    const window = 'formatRange' in Intl.DateTimeFormat.prototype
        ? dates.formatRange(period.from, period.to)
        : `${dates.format(period.from)} – ${dates.format(period.to)}`;

    if (visual.kind === FinanceChatVisualKindEnum.MONTHS) {
        return tool === FinanceChatToolEnum.SPENDING_TREND && isNotEmptyArray(visual.months)
            ? `${labels.monthly}\n${window} · ${currency}`
            : null;
    }

    if (!isNotEmptyArray(visual.rows)) {
        return null;
    }

    if (tool === FinanceChatToolEnum.BUDGET_STATUS) {
        const title = visual.rows.length > 1 ? labels.budgetLimits : labels.budget;

        return `${title}\n${window} · ${visual.currencyCode ?? visual.symbol}`;
    }

    if (tool !== FinanceChatToolEnum.SPENDING_SUMMARY) {
        return null;
    }

    const groups = new Map<FinanceGroupByEnum, string>([
        [FinanceGroupByEnum.CATEGORY, labels.category],
        [FinanceGroupByEnum.MERCHANT, labels.merchant]
    ]);
    const title = isDefined(source.spendingScope) ? groups.get(source.spendingScope.groupBy) : null;

    return `${title ?? labels.breakdown}\n${window} · ${currency}`;
};

export const formatFinanceTable = (
    source: FinanceChatSourceInterface | undefined,
    language: LanguageEnum,
    input: Pick<FinanceChatAskInterface, 'today' | 'baseCurrency' | 'baseCurrencySymbol'>,
    previous: boolean
): FinanceChatEvent => {
    const invalid = { type: FinanceChatEventEnum.ANSWER_DONE, text: FINANCE_TABLE_CLARIFICATION[language], sources: [] } as const;

    if (!isDefined(source) || (isDefined(source.insightScope) && source.insightScope.today !== input.today) ||
        (source.tool !== FinanceChatToolEnum.BUDGET_STATUS && isNotEmptyString(input.baseCurrencySymbol) && input.baseCurrencySymbol !== source.visual?.symbol)) {
        return invalid;
    }

    const summary = heading(source, language, input.baseCurrency);

    return isNotEmptyString(summary)
        ? { type: FinanceChatEventEnum.ANSWER_DONE, text: previous ? `${LABELS[language].previous}\n${summary}` : summary, sources: [{ ...source, table: true }] }
        : invalid;
};
