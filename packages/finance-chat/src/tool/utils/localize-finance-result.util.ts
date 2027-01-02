import { LanguageEnum } from '@budgie/contracts';
import { isValid } from 'date-fns/isValid';
import { parseISO } from 'date-fns/parseISO';

import { isDefined, isNotEmptyString, isString } from '@rnw-community/shared';

import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { FINANCE_TOOL_NOTE, FINANCE_TOOL_VALUE } from '../constant/finance-tool-text.constant';
import { UNVALUED_ACCOUNTS_RESULT } from '../constant/unvalued-accounts-result.constant';

import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';

const LANGUAGE_INDEX = {
    [LanguageEnum.EN]: 0,
    [LanguageEnum.UK]: 1,
    [LanguageEnum.DE]: 2,
    [LanguageEnum.FR]: 3,
    [LanguageEnum.ES]: 4
} as const satisfies Record<LanguageEnum, number>;

const amount = (value: string, language: LanguageEnum) =>
    value.replace(/^([^\d\s]*\s?)(\d+(?:,\d{3})*(?:\.\d{1,20})?)(?=\s|%|$)/u, (_match, prefix: string, digits: string) => {
        const places = digits.split('.').at(1)?.length ?? 0;
        const format = new Intl.NumberFormat(language, { minimumFractionDigits: places, maximumFractionDigits: places });

        return prefix + format.format(Number(digits.replaceAll(',', '')));
    });

const calendarLabel = (value: Date | string, language: LanguageEnum, includeYear = true) => {
    const date = isString(value) ? parseISO(value) : value;
    const monthOnly = isString(value) && /^\d{4}-\d{2}$/u.test(value);

    if (!isValid(date)) {
        return '';
    }

    return new Intl.DateTimeFormat(language, {
        month: 'long',
        ...(!monthOnly && { day: 'numeric' }),
        ...(includeYear && { year: 'numeric' })
    }).format(date);
};

const periodLabels = (result: FinanceToolResultInterface, language: LanguageEnum) =>
    result.periods.map(({ from, to }) => {
        const labels = [from, to]
            .filter(isDefined)
            .map(date => calendarLabel(date, language))
            .filter(isNotEmptyString);

        return [...new Set(labels)].join(' – ');
    });

const categoryShare = (share: number | undefined, language: LanguageEnum): string => {
    if (!isDefined(share)) {
        return '';
    }

    const minimum = 0.001;
    const maximum = 1 - minimum;
    const highShareThreshold = 0.99;
    const precision = share < 0.1 || share > highShareThreshold ? 1 : 0;
    const formatter = new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: precision });

    if (share < minimum) {
        return `<${formatter.format(minimum)}`;
    }

    return share > maximum && share < 1 ? `>${formatter.format(maximum)}` : formatter.format(share);
};

const change = (value: string) => {
    if (value === FINANCE_TOOL_VALUE.CHANGE_SAME) {
        return '=';
    }

    const { CHANGE_MORE, CHANGE_LESS } = FINANCE_TOOL_VALUE;

    if (value.endsWith(CHANGE_MORE)) {
        return `+${value.slice(0, -CHANGE_MORE.length).trimEnd()}`;
    }

    return value.endsWith(CHANGE_LESS) ? `−${value.slice(0, -CHANGE_LESS.length).trimEnd()}` : '';
};

const translator =
    (language: LanguageEnum) =>
    (...words: [english: string, ukrainian: string, german: string, french: string, spanish: string]) =>
        words[LANGUAGE_INDEX[language]];

const resultLabels = (text: ReturnType<typeof translator>) => {
    const active = text(
        'Your active accounts',
        'Ваші активні рахунки',
        'Deine aktiven Konten',
        'Vos comptes actifs',
        'Tus cuentas activas'
    );
    const bank = text('Bank & cash', 'Банк і готівка', 'Bank und Bargeld', 'Banque et espèces', 'Banco y efectivo');
    const saved = text('Savings', 'Заощадження', 'Ersparnisse', 'Épargne', 'Ahorros');
    const income = text('Income', 'Доходи', 'Einnahmen', 'Revenus', 'Ingresos');
    const spent = text('Spending', 'Витрати', 'Ausgaben', 'Dépenses', 'Gastos');
    const left = text('Left over', 'Залишок', 'Übrig', 'Solde', 'Saldo');
    const months = (duration: string) => {
        const unit = duration === '1' ? text('month', 'міс.', 'Monat', 'mois', 'mes') : text('months', 'міс.', 'Monate', 'mois', 'meses');

        return `${duration} ${unit}`;
    };
    const history = text('Insufficient history.', 'Бракує історії.', 'Zu wenig Daten.', 'Historique insuffisant.', 'Falta historial.');

    const changes = text('Largest changes', 'Найбільші зміни', 'Größte Änderungen', 'Principales variations', 'Mayores cambios');
    const largest = text(
        'Largest purchase after refunds',
        'Найбільша покупка після вирахування повернень',
        'Größter Einkauf nach Abzug von Erstattungen',
        'Plus gros achat, remboursements déduits',
        'Mayor compra tras descontar los reembolsos'
    );

    return { active, bank, saved, income, spent, left, months, history, changes, largest };
};

const starterNotice = (tool: FinanceChatToolEnum, note: string | null, text: ReturnType<typeof translator>) => {
    if (tool === FinanceChatToolEnum.BUDGET_STATUS && note === FINANCE_TOOL_NOTE.NO_BUDGET) {
        return text(
            'There’s no active main budget to check.',
            'Немає активного основного бюджету для перевірки.',
            'Es gibt kein aktives Hauptbudget.',
            'Aucun budget principal n’est actif.',
            'No hay un presupuesto principal activo.'
        );
    }

    if (tool === FinanceChatToolEnum.SPENDING_SUMMARY && note === FINANCE_TOOL_NOTE.NO_DATA) {
        return text(
            'There’s no spending recorded this month.',
            'Цього місяця витрат ще не зафіксовано.',
            'Für diesen Monat sind keine Ausgaben erfasst.',
            'Aucune dépense enregistrée ce mois-ci.',
            'No hay gastos registrados este mes.'
        );
    }

    if (tool === FinanceChatToolEnum.SPENDING_TREND && note === FINANCE_TOOL_NOTE.NO_DATA) {
        return text(
            'No transactions were recorded in the last six months.',
            'За останні шість місяців немає записів про операції.',
            'In den letzten sechs Monaten wurden keine Transaktionen erfasst.',
            'Aucune opération enregistrée au cours des six derniers mois.',
            'No hay transacciones registradas en los últimos seis meses.'
        );
    }

    return null;
};

const unavailable = (note: string | null, text: ReturnType<typeof translator>, rows: readonly ((key: string) => string)[]) => {
    switch (note) {
        case FINANCE_TOOL_NOTE.NO_DATA:
            return text('No matching transactions.', 'Немає таких операцій.', 'Keine Treffer.', 'Aucun résultat.', 'Sin coincidencias.');
        case FINANCE_TOOL_NOTE.NO_ACCOUNTS:
            return text('No accounts.', 'Немає рахунків.', 'Keine Konten.', 'Aucun compte.', 'No hay cuentas.');
        case FINANCE_TOOL_NOTE.NO_RECURRING:
            return text(
                'No recurring bills.',
                'Немає регулярних платежів.',
                'Keine laufenden Zahlungen.',
                'Aucun paiement récurrent.',
                'Sin pagos periódicos.'
            );
        case FINANCE_TOOL_NOTE.UNMATCHED_BUDGET:
        case FINANCE_TOOL_NOTE.UNMATCHED_FILTER:
            return text('No match found.', 'Збігів немає.', 'Kein Treffer.', 'Aucun résultat.', 'Sin coincidencias.');
        case FINANCE_TOOL_NOTE.AMBIGUOUS_NAME: {
            const choices = rows.map(row =>
                row('candidate')
                    .replace(/\(account\)$/u, `(${text('account', 'рахунок', 'Konto', 'compte', 'cuenta')})`)
                    .replace(/\(tag\)$/u, `(${text('tag', 'мітка', 'Tag', 'étiquette', 'etiqueta')})`)
                    .replace(/\(category\)$/u, `(${text('category', 'категорія', 'Kategorie', 'catégorie', 'categoría')})`)
            );

            return [text('Which one?', 'Який варіант?', 'Welcher Eintrag?', 'Quel choix ?', '¿Cuál?'), ...choices]
                .filter(isNotEmptyString)
                .join('\n');
        }
        case null:
        default:
            return null;
    }
};

export const localizeFinanceResult = (result: FinanceToolResultInterface, language: LanguageEnum) => {
    const text = translator(language);
    const rateWarning = text('Missing exchange rates.', 'Бракує курсів.', 'Kurse fehlen.', 'Taux manquants.', 'Faltan tipos de cambio.');
    const missingRates = result.note === UNVALUED_ACCOUNTS_RESULT.note ? rateWarning : null;
    const read =
        (fields: FinanceToolResultInterface['summary']) =>
        (key: string, label = '') => {
            const value =
                fields
                    .find(field => field.key === key)
                    ?.value.trim()
                    .replaceAll(/\s+/gu, ' ') ?? '';

            if (!isNotEmptyString(value) || ['name', 'title', 'category', 'grew', 'candidate', 'due_count_next_14_days'].includes(key)) {
                return value;
            }

            if (['date', 'month', 'runs_out', 'reached_in', 'due', 'peak_month'].includes(key)) {
                return calendarLabel(value, language, key !== 'due' && key !== 'peak_month');
            }

            const displayValue = key === 'months_money_lasts' ? value.replaceAll(FINANCE_TOOL_VALUE.MORE_THAN, '>') : value;
            const formatted = `${label} ${amount(displayValue, language)}`.trim();

            return key === 'change' ? change(formatted) : formatted;
        };

    const rows = result.rows.map(read);
    const end = result.periods.at(0)?.to;

    return {
        result,
        language,
        formatMoney: (value: string) => amount(value, language),
        formatDay: (date: Date) => calendarLabel(date, language),
        text,
        rateWarning,
        missingRates,
        get: read(result.summary),
        rows,
        labels: () => resultLabels(text),
        starterNotice: (tool: FinanceChatToolEnum) => missingRates ?? starterNotice(tool, result.note, text),
        unavailable: () => unavailable(result.note, text, rows),
        categoryShare: () => categoryShare(result.topCategoryShare, language),
        periodEnd: () => (isDefined(end) ? calendarLabel(end, language, false) : ''),
        periodLabels: () => periodLabels(result, language)
    };
};
