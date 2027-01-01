import { BudgetPaceStatusEnum } from '@budgie/budget';
import { LanguageEnum } from '@budgie/contracts';
import { isValid } from 'date-fns/isValid';
import { parseISO } from 'date-fns/parseISO';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { FINANCE_TOOL_NOTE, FINANCE_TOOL_UNTITLED } from '../constant/finance-tool-text.constant';
import { FinanceGroupByEnum } from '../enum/finance-group-by.enum';

import type { FinanceToolFieldInterface } from '../../engine/interface/finance-tool-field.interface';
import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';

const firstValue = (fields: readonly FinanceToolFieldInterface[], key: string) =>
    fields.find(field => field.key === key)?.value.trim() ?? '';

const budgetAnswer = (result: FinanceToolResultInterface, language: LanguageEnum): string | null => {
    const values = new Map(result.summary.map(field => [field.key, field.value]));
    const spent = values.get('spent') ?? '';
    const limit = values.get('limit') ?? '';
    const left = values.get('left') ?? '';
    const projectedOver = values.get('projected_over') ?? '';
    const status = result.budgetPace;
    const missing = result.note === FINANCE_TOOL_NOTE.NO_BUDGET;

    if (!missing && (!isDefined(status) || !isNotEmptyString(spent) || !isNotEmptyString(limit) || !isNotEmptyString(left))) {
        return null;
    }

    if (status === BudgetPaceStatusEnum.AHEAD && !isNotEmptyString(projectedOver)) {
        return null;
    }

    const messages = {
        [LanguageEnum.EN]: {
            missing: 'There’s no active main budget to check.',
            details: `You’ve spent ${spent} of ${limit}. After upcoming bills and reserves, the balance is ${left}.`,
            [BudgetPaceStatusEnum.ON_TRACK]: 'You’re on track to stay within budget.',
            [BudgetPaceStatusEnum.AHEAD]: `At this pace, you’re projected to go ${projectedOver} over budget.`,
            [BudgetPaceStatusEnum.OVER]: 'You’re already over budget.',
            [BudgetPaceStatusEnum.TOO_EARLY]: 'You’re within budget so far, but it’s too early for a forecast.'
        },
        [LanguageEnum.UK]: {
            missing: 'Немає активного основного бюджету для перевірки.',
            details: `Ви витратили ${spent} із ${limit}. З урахуванням майбутніх платежів і резервів залишок становить ${left}.`,
            [BudgetPaceStatusEnum.ON_TRACK]: 'За прогнозом ви вкладетеся в бюджет.',
            [BudgetPaceStatusEnum.AHEAD]: `За такого темпу ви можете перевищити бюджет на ${projectedOver}.`,
            [BudgetPaceStatusEnum.OVER]: 'Ви вже перевищили бюджет.',
            [BudgetPaceStatusEnum.TOO_EARLY]: 'Поки що ви вкладаєтеся в бюджет, але для прогнозу ще зарано.'
        },
        [LanguageEnum.DE]: {
            missing: 'Es gibt kein aktives Hauptbudget.',
            details: `Du hast ${spent} von ${limit} ausgegeben. Nach anstehenden Zahlungen und Rücklagen beträgt der Saldo ${left}.`,
            [BudgetPaceStatusEnum.ON_TRACK]: 'Du bleibst voraussichtlich im Budget.',
            [BudgetPaceStatusEnum.AHEAD]: `Bei diesem Tempo überschreitest du dein Budget voraussichtlich um ${projectedOver}.`,
            [BudgetPaceStatusEnum.OVER]: 'Du hast dein Budget bereits überschritten.',
            [BudgetPaceStatusEnum.TOO_EARLY]: 'Du liegst bisher im Budget, aber für eine Prognose ist es noch zu früh.'
        },
        [LanguageEnum.FR]: {
            missing: 'Aucun budget principal n’est actif.',
            details: `Tu as dépensé ${spent} sur ${limit}. Après les paiements à venir et les réserves, le solde est de ${left}.`,
            [BudgetPaceStatusEnum.ON_TRACK]: 'Tu restes dans ton budget selon les prévisions.',
            [BudgetPaceStatusEnum.AHEAD]: `À ce rythme, tu risques de dépasser ton budget de ${projectedOver}.`,
            [BudgetPaceStatusEnum.OVER]: 'Tu as déjà dépassé ton budget.',
            [BudgetPaceStatusEnum.TOO_EARLY]: 'Tu respectes ton budget pour le moment, mais il est trop tôt pour une prévision.'
        },
        [LanguageEnum.ES]: {
            missing: 'No hay un presupuesto principal activo.',
            details: `Has gastado ${spent} de ${limit}. Tras los próximos pagos y las reservas, el saldo es de ${left}.`,
            [BudgetPaceStatusEnum.ON_TRACK]: 'Según la previsión, te mantendrás dentro del presupuesto.',
            [BudgetPaceStatusEnum.AHEAD]: `A este ritmo, se prevé que superes el presupuesto en ${projectedOver}.`,
            [BudgetPaceStatusEnum.OVER]: 'Ya has superado el presupuesto.',
            [BudgetPaceStatusEnum.TOO_EARLY]: 'Por ahora estás dentro del presupuesto, pero es pronto para hacer una previsión.'
        }
    } satisfies Record<LanguageEnum, Record<BudgetPaceStatusEnum | 'missing' | 'details', string>>;
    const message = messages[language];

    return missing || !isDefined(status) ? message.missing : `${message[status]} ${message.details}`;
};

const categoryAnswer = (result: FinanceToolResultInterface, language: LanguageEnum): string | null => {
    if (result.note === FINANCE_TOOL_NOTE.NO_DATA) {
        const empty = {
            [LanguageEnum.EN]: 'There’s no spending recorded this month.',
            [LanguageEnum.UK]: 'Цього місяця витрат ще не зафіксовано.',
            [LanguageEnum.DE]: 'Für diesen Monat sind keine Ausgaben erfasst.',
            [LanguageEnum.FR]: 'Aucune dépense enregistrée ce mois-ci.',
            [LanguageEnum.ES]: 'No hay gastos registrados este mes.'
        } satisfies Record<LanguageEnum, string>;

        return empty[language];
    }

    const first = result.rows.at(0) ?? [];
    const amount = firstValue(first, 'amount');
    const name = firstValue(first, 'name').replaceAll(/\s+/gu, ' ');

    if (!isNotEmptyString(amount) || !isNotEmptyString(name)) {
        return null;
    }

    const untitled = {
        [LanguageEnum.EN]: 'Uncategorized',
        [LanguageEnum.UK]: 'Без категорії',
        [LanguageEnum.DE]: 'Ohne Kategorie',
        [LanguageEnum.FR]: 'Sans catégorie',
        [LanguageEnum.ES]: 'Sin categoría'
    } satisfies Record<LanguageEnum, string>;
    const title = name === FINANCE_TOOL_UNTITLED[FinanceGroupByEnum.CATEGORY] ? untitled[language] : name;
    const answers = {
        [LanguageEnum.EN]: `Your largest spending category this month is ${title} at ${amount}.`,
        [LanguageEnum.UK]: `Найбільше витрат цього місяця в категорії «${title}» — ${amount}.`,
        [LanguageEnum.DE]: `Diesen Monat hast du mit ${amount} am meisten in der Kategorie „${title}“ ausgegeben.`,
        [LanguageEnum.FR]: `Ce mois-ci, ta première catégorie de dépenses est « ${title} » avec ${amount}.`,
        [LanguageEnum.ES]: `Este mes, la categoría en la que más has gastado es «${title}», con ${amount}.`
    } satisfies Record<LanguageEnum, string>;

    return answers[language];
};

const billsAnswer = (result: FinanceToolResultInterface, language: LanguageEnum): string | null => {
    const count = firstValue(result.summary, 'due_count_next_14_days');

    if (count === '0') {
        const empty = {
            [LanguageEnum.EN]: 'No recurring bills are due in the next 14 days.',
            [LanguageEnum.UK]: 'У найближчі 14 днів немає запланованих регулярних платежів.',
            [LanguageEnum.DE]: 'In den nächsten 14 Tagen sind keine regelmäßigen Zahlungen fällig.',
            [LanguageEnum.FR]: 'Aucune facture récurrente à payer dans les 14 prochains jours.',
            [LanguageEnum.ES]: 'No hay pagos periódicos previstos en los próximos 14 días.'
        } satisfies Record<LanguageEnum, string>;

        return empty[language];
    }

    const total = firstValue(result.summary, 'due_total');
    const name = firstValue(result.summary, 'name').replaceAll(/\s+/gu, ' ');
    const date = parseISO(firstValue(result.summary, 'due'));

    if (!/^[1-9]\d*$/u.test(count) || !isNotEmptyString(total) || !isNotEmptyString(name) || !isValid(date)) {
        return null;
    }

    const due = new Intl.DateTimeFormat(language, { month: 'long', day: 'numeric' }).format(date);
    const answers = {
        [LanguageEnum.EN]: `Recurring bills total ${total} over the next 14 days. ${name} is due first on ${due}.`,
        [LanguageEnum.UK]: `За найближчі 14 днів сума регулярних платежів становитиме ${total}. Перший платіж — ${name}, ${due}.`,
        [LanguageEnum.DE]: `In den nächsten 14 Tagen sind regelmäßige Zahlungen von insgesamt ${total} fällig. Als Erstes steht ${name} am ${due} an.`,
        [LanguageEnum.FR]: `Tes factures récurrentes totalisent ${total} sur les 14 prochains jours. La première échéance est celle de ${name} le ${due}.`,
        [LanguageEnum.ES]: `Los pagos periódicos de los próximos 14 días suman ${total}. El primero es ${name}, el ${due}.`
    } satisfies Record<LanguageEnum, string>;

    return answers[language];
};

const trendAnswer = (result: FinanceToolResultInterface, language: LanguageEnum): string | null => {
    if (result.note === FINANCE_TOOL_NOTE.NO_DATA) {
        const empty = {
            [LanguageEnum.EN]: 'No transactions were recorded in the last six months.',
            [LanguageEnum.UK]: 'За останні шість місяців немає записів про операції.',
            [LanguageEnum.DE]: 'In den letzten sechs Monaten wurden keine Transaktionen erfasst.',
            [LanguageEnum.FR]: 'Aucune opération enregistrée au cours des six derniers mois.',
            [LanguageEnum.ES]: 'No hay transacciones registradas en los últimos seis meses.'
        } satisfies Record<LanguageEnum, string>;

        return empty[language];
    }

    const spent = firstValue(result.rows.at(0) ?? [], 'spent');
    const average = firstValue(result.summary, 'average_spent_per_month');

    if (!isNotEmptyString(spent) || (result.rows.length > 1 && !isNotEmptyString(average))) {
        return null;
    }

    const answers = {
        [LanguageEnum.EN]: [`You’ve spent ${spent} so far this month.`, `Spending averaged ${average} per month across the complete months shown.`],
        [LanguageEnum.UK]: [`Цього місяця ви вже витратили ${spent}.`, `За повні місяці на графіку витрати в середньому становили ${average} на місяць.`],
        [LanguageEnum.DE]: [`Diesen Monat hast du bisher ${spent} ausgegeben.`, `Im Schnitt waren es ${average} pro vollem Monat im Diagramm.`],
        [LanguageEnum.FR]: [`Tu as dépensé ${spent} depuis le début du mois.`, `Sur les mois complets affichés, tes dépenses ont atteint en moyenne ${average} par mois.`],
        [LanguageEnum.ES]: [`Llevas gastados ${spent} este mes.`, `El gasto medio de los meses completos del gráfico fue de ${average} al mes.`]
    } satisfies Record<LanguageEnum, readonly [string, string]>;
    const [current, comparison] = answers[language];

    return isNotEmptyString(average) ? `${current} ${comparison}` : current;
};

export const formatFinanceStarterAnswer = (tool: FinanceChatToolEnum, result: FinanceToolResultInterface, language: LanguageEnum): string | null => {
    switch (tool) {
        case FinanceChatToolEnum.SPENDING_SUMMARY:
            return categoryAnswer(result, language);
        case FinanceChatToolEnum.BUDGET_STATUS:
            return budgetAnswer(result, language);
        case FinanceChatToolEnum.RECURRING_CHARGES:
            return billsAnswer(result, language);
        case FinanceChatToolEnum.SPENDING_TREND:
            return trendAnswer(result, language);
        default:
            return null;
    }
};
