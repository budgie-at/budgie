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

const firstAmount = (fields: readonly FinanceToolFieldInterface[], key: string, language: LanguageEnum): string =>
    firstValue(fields, key).replace(/\d[\d,]*(?:\.\d{2})?$/u, digits => {
        const places = digits.includes('.') ? 2 : 0;

        return new Intl.NumberFormat(language, { minimumFractionDigits: places, maximumFractionDigits: places }).format(
            Number(digits.replaceAll(',', ''))
        );
    });

const budgetDeductions = (summary: readonly FinanceToolFieldInterface[], language: LanguageEnum): string => {
    const upcoming = firstAmount(summary, 'upcoming', language);
    const reserved = firstAmount(summary, 'reserved', language);
    const messages = {
        [LanguageEnum.EN]: [`${upcoming} in expected bills`, `${reserved} set aside`, ' and '],
        [LanguageEnum.UK]: [`очікувані платежі на ${upcoming}`, `резерв у ${reserved}`, ' та '],
        [LanguageEnum.DE]: [`erwarteten Zahlungen von ${upcoming}`, `Rücklagen von ${reserved}`, ' und '],
        [LanguageEnum.FR]: [`${upcoming} de paiements prévus`, `${reserved} de réserves`, ' et '],
        [LanguageEnum.ES]: [`${upcoming} en pagos previstos`, `${reserved} en reservas`, ' y ']
    } satisfies Record<LanguageEnum, readonly [string, string, string]>;
    const [bills, reserves, separator] = messages[language];

    return [isNotEmptyString(upcoming) && bills, isNotEmptyString(reserved) && reserves].filter(isNotEmptyString).join(separator);
};

const budgetRemainder = (left: string, result: FinanceToolResultInterface, language: LanguageEnum) => {
    const short = left.startsWith('-');
    const amount = short ? left.slice(1) : left;
    const end = result.periods.at(0)?.to;
    const date = isDefined(end) && isValid(end) ? new Intl.DateTimeFormat(language, { month: 'long', day: 'numeric' }).format(end) : null;
    const deductions = budgetDeductions(result.summary, language);
    const hasDeductions = isNotEmptyString(deductions);
    const hasReserves = isNotEmptyString(firstValue(result.summary, 'reserved'));
    const billsOverBudget = short && hasDeductions && !hasReserves;
    const messages = {
        [LanguageEnum.EN]: [
            `${hasDeductions ? `With ${deductions}, you` : 'You'} have ${amount} left`,
            hasReserves
                ? `With ${deductions}, your budget would fall short by ${amount}`
                : `With ${deductions}, you’d be ${amount} over budget`,
            `You’re ${amount} over budget`,
            billsOverBudget ? ` by ${date}` : ` through ${date}`
        ],
        [LanguageEnum.UK]: [
            `${hasDeductions ? `Якщо врахувати ${deductions}, залишається` : 'Залишається'} ${amount}`,
            `Якщо врахувати ${deductions}, у бюджеті бракуватиме ${amount}`,
            `Ви перевищили бюджет на ${amount}`,
            ` до ${date} включно`
        ],
        [LanguageEnum.DE]: [
            `${hasDeductions ? `Mit ${deductions}` : 'Damit'} bleiben im Budget ${amount} übrig`,
            hasReserves
                ? `Mit ${deductions} würden im Budget ${amount} fehlen`
                : `Mit ${deductions} lägst du${isDefined(date) ? ` am ${date}` : ''} ${amount} über dem Budget`,
            `Du hast das Budget um ${amount} überschritten`,
            billsOverBudget ? '' : ` bis zum ${date}`
        ],
        [LanguageEnum.FR]: [
            `${hasDeductions ? `Avec ${deductions}, il` : 'Il'} te reste ${amount}`,
            `Avec ${deductions}, il manquerait ${amount} dans ton budget`,
            `Tu as dépassé ton budget de ${amount}`,
            ` jusqu’au ${date}`
        ],
        [LanguageEnum.ES]: [
            `${hasDeductions ? `Con ${deductions}, te` : 'Te'} quedan ${amount}`,
            `Con ${deductions}, faltarían ${amount} en tu presupuesto`,
            `Has superado tu presupuesto en ${amount}`,
            ` hasta el ${date}`
        ]
    } satisfies Record<LanguageEnum, readonly [string, string, string, string]>;
    const [remaining, shortfall, exceeded, horizon] = messages[language];
    const deficit = hasDeductions ? shortfall : exceeded;

    return { impact: `${short ? deficit : remaining}${isDefined(date) ? horizon : ''}.`, hasDeductions };
};

const budgetAnswer = (result: FinanceToolResultInterface, language: LanguageEnum): string | null => {
    const spent = firstAmount(result.summary, 'spent', language);
    const limit = firstAmount(result.summary, 'limit', language);
    const left = firstAmount(result.summary, 'left', language);
    const projectedOver = firstAmount(result.summary, 'projected_over', language);
    const status = result.budgetPace;

    if (result.note === FINANCE_TOOL_NOTE.NO_BUDGET) {
        const missing = {
            [LanguageEnum.EN]: 'There’s no active main budget to check.',
            [LanguageEnum.UK]: 'Немає активного основного бюджету для перевірки.',
            [LanguageEnum.DE]: 'Es gibt kein aktives Hauptbudget.',
            [LanguageEnum.FR]: 'Aucun budget principal n’est actif.',
            [LanguageEnum.ES]: 'No hay un presupuesto principal activo.'
        } satisfies Record<LanguageEnum, string>;

        return missing[language];
    }

    if (!isDefined(status) || !isNotEmptyString(spent) || !isNotEmptyString(limit) || !isNotEmptyString(left)) {
        return null;
    }

    if (status === BudgetPaceStatusEnum.AHEAD && !isNotEmptyString(projectedOver)) {
        return null;
    }

    const messages = {
        [LanguageEnum.EN]: {
            details: `You’ve spent ${spent} of ${limit}.`,
            [BudgetPaceStatusEnum.ON_TRACK]: 'You’re on track to stay within budget.',
            [BudgetPaceStatusEnum.AHEAD]: `At this pace, you’re projected to go ${projectedOver} over budget.`,
            [BudgetPaceStatusEnum.OVER]: 'You’re already over budget.',
            [BudgetPaceStatusEnum.TOO_EARLY]: 'You’re within budget so far, but it’s too early for a forecast.'
        },
        [LanguageEnum.UK]: {
            details: `Ви витратили ${spent} із ${limit}.`,
            [BudgetPaceStatusEnum.ON_TRACK]: 'За прогнозом ви вкладетеся в бюджет.',
            [BudgetPaceStatusEnum.AHEAD]: `За такого темпу ви можете перевищити бюджет на ${projectedOver}.`,
            [BudgetPaceStatusEnum.OVER]: 'Ви вже перевищили бюджет.',
            [BudgetPaceStatusEnum.TOO_EARLY]: 'Поки що ви вкладаєтеся в бюджет, але для прогнозу ще зарано.'
        },
        [LanguageEnum.DE]: {
            details: `Du hast ${spent} von ${limit} ausgegeben.`,
            [BudgetPaceStatusEnum.ON_TRACK]: 'Du bleibst voraussichtlich im Budget.',
            [BudgetPaceStatusEnum.AHEAD]: `Bei diesem Tempo überschreitest du dein Budget voraussichtlich um ${projectedOver}.`,
            [BudgetPaceStatusEnum.OVER]: 'Du hast dein Budget bereits überschritten.',
            [BudgetPaceStatusEnum.TOO_EARLY]: 'Du liegst bisher im Budget, aber für eine Prognose ist es noch zu früh.'
        },
        [LanguageEnum.FR]: {
            details: `Tu as dépensé ${spent} sur ${limit}.`,
            [BudgetPaceStatusEnum.ON_TRACK]: 'Tu restes dans ton budget selon les prévisions.',
            [BudgetPaceStatusEnum.AHEAD]: `À ce rythme, tu risques de dépasser ton budget de ${projectedOver}.`,
            [BudgetPaceStatusEnum.OVER]: 'Tu as déjà dépassé ton budget.',
            [BudgetPaceStatusEnum.TOO_EARLY]: 'Tu respectes ton budget pour le moment, mais il est trop tôt pour une prévision.'
        },
        [LanguageEnum.ES]: {
            details: `Has gastado ${spent} de ${limit}.`,
            [BudgetPaceStatusEnum.ON_TRACK]: 'Según la previsión, te mantendrás dentro del presupuesto.',
            [BudgetPaceStatusEnum.AHEAD]: `A este ritmo, se prevé que superes el presupuesto en ${projectedOver}.`,
            [BudgetPaceStatusEnum.OVER]: 'Ya has superado el presupuesto.',
            [BudgetPaceStatusEnum.TOO_EARLY]: 'Por ahora estás dentro del presupuesto, pero es pronto para hacer una previsión.'
        }
    } satisfies Record<LanguageEnum, Record<BudgetPaceStatusEnum | 'details', string>>;
    const message = messages[language];
    const { impact, hasDeductions } = budgetRemainder(left, result, language);

    if (left.startsWith('-') && status !== BudgetPaceStatusEnum.AHEAD) {
        const alreadyOver = status === BudgetPaceStatusEnum.OVER && hasDeductions;

        return [alreadyOver && message[status], impact, message.details].filter(isNotEmptyString).join(' ');
    }

    return `${message[status]} ${message.details} ${impact}`;
};

const categoryTitle = (name: string, language: LanguageEnum): string => {
    const untitled = {
        [LanguageEnum.EN]: 'Uncategorized',
        [LanguageEnum.UK]: 'Без категорії',
        [LanguageEnum.DE]: 'Ohne Kategorie',
        [LanguageEnum.FR]: 'Sans catégorie',
        [LanguageEnum.ES]: 'Sin categoría'
    } satisfies Record<LanguageEnum, string>;

    return name === FINANCE_TOOL_UNTITLED[FinanceGroupByEnum.CATEGORY] ? untitled[language] : name;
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
    const amount = firstAmount(first, 'amount', language);
    const name = firstValue(first, 'name').replaceAll(/\s+/gu, ' ');
    const total = firstAmount(result.summary, 'total', language);
    const share = firstValue(result.summary, 'top_category_share');

    if (!isNotEmptyString(amount) || !isNotEmptyString(name) || !isNotEmptyString(total)) {
        return null;
    }

    const title = categoryTitle(name, language);
    const answers = {
        [LanguageEnum.EN]: isNotEmptyString(share)
            ? `${title} is your biggest category this month at ${amount}, or ${share} of your ${total} in spending.`
            : `${title} is your biggest category this month at ${amount}. Total spending is ${total}.`,
        [LanguageEnum.UK]: isNotEmptyString(share)
            ? `Найбільше витрат цього місяця в категорії «${title}» — ${amount}. Це ${share} від загальної суми витрат ${total}.`
            : `Найбільше витрат цього місяця в категорії «${title}» — ${amount}. Загалом витрачено ${total}.`,
        [LanguageEnum.DE]: isNotEmptyString(share)
            ? `Diesen Monat hast du mit ${amount} am meisten für „${title}“ ausgegeben. Das sind ${share} deiner Gesamtausgaben von ${total}.`
            : `Diesen Monat hast du mit ${amount} am meisten für „${title}“ ausgegeben. Insgesamt waren es ${total}.`,
        [LanguageEnum.FR]: isNotEmptyString(share)
            ? `Ce mois-ci, « ${title} » arrive en tête avec ${amount}, soit ${share} de tes dépenses totales de ${total}.`
            : `Ce mois-ci, « ${title} » arrive en tête avec ${amount} sur un total de ${total}.`,
        [LanguageEnum.ES]: isNotEmptyString(share)
            ? `Este mes, la categoría con más gasto es «${title}», con ${amount}. Es el ${share} del gasto total de ${total}.`
            : `Este mes, la categoría con más gasto es «${title}», con ${amount} de un total de ${total}.`
    } satisfies Record<LanguageEnum, string>;

    return answers[language];
};

const billsAnswer = (result: FinanceToolResultInterface, language: LanguageEnum): string | null => {
    const count = firstValue(result.summary, 'due_count_next_14_days');

    if (count === '0') {
        const empty = {
            [LanguageEnum.EN]: 'No recurring bills are expected in the next 14 days.',
            [LanguageEnum.UK]: 'У найближчі 14 днів не очікується регулярних платежів.',
            [LanguageEnum.DE]: 'In den nächsten 14 Tagen werden keine regelmäßigen Zahlungen erwartet.',
            [LanguageEnum.FR]: 'Aucune facture récurrente prévue dans les 14 prochains jours.',
            [LanguageEnum.ES]: 'No hay pagos periódicos previstos en los próximos 14 días.'
        } satisfies Record<LanguageEnum, string>;

        return empty[language];
    }

    const total = firstAmount(result.summary, 'due_total', language);
    const name = firstValue(result.summary, 'name').replaceAll(/\s+/gu, ' ');
    const date = parseISO(firstValue(result.summary, 'due'));

    if (!/^[1-9]\d*$/u.test(count) || !isNotEmptyString(total) || !isNotEmptyString(name) || !isValid(date)) {
        return null;
    }

    const due = new Intl.DateTimeFormat(language, { month: 'long', day: 'numeric' }).format(date);
    const single = count === '1';
    const answers = {
        [LanguageEnum.EN]: single
            ? `${count} recurring bill is expected in the next 14 days, ${total} for ${name} on ${due}.`
            : `${count} recurring bills totaling ${total} are expected in the next 14 days. First up is ${name} on ${due}.`,
        [LanguageEnum.UK]: `Очікувана сума платежів за наступні 14 днів — ${total} (усього ${count}). Перший — ${name}, ${due}.`,
        [LanguageEnum.DE]: single
            ? `In den nächsten 14 Tagen wird ${count} Zahlung erwartet, ${total} für ${name} am ${due}.`
            : `In den nächsten 14 Tagen werden ${count} Zahlungen über insgesamt ${total} erwartet. Als Erstes steht ${name} am ${due} an.`,
        [LanguageEnum.FR]: single
            ? `Dans les 14 prochains jours, ${count} paiement est prévu pour ${name}, soit ${total} le ${due}.`
            : `${count} paiements sont prévus dans les 14 prochains jours pour un total de ${total}. Le premier concerne ${name} le ${due}.`,
        [LanguageEnum.ES]: single
            ? `Se prevé ${count} pago en los próximos 14 días, de ${total} por ${name} el ${due}.`
            : `Se prevén ${count} pagos por un total de ${total} en los próximos 14 días. El primero es ${name}, el ${due}.`
    } satisfies Record<LanguageEnum, string>;

    return answers[language];
};

const currentMonthAnswer = (spent: string, language: LanguageEnum): string => {
    const answers = {
        [LanguageEnum.EN]: `${spent} is recorded for this month.`,
        [LanguageEnum.UK]: `За цей місяць зафіксовано витрат на ${spent}.`,
        [LanguageEnum.DE]: `Für diesen Monat sind ${spent} erfasst.`,
        [LanguageEnum.FR]: `Les dépenses enregistrées ce mois-ci s’élèvent à ${spent}.`,
        [LanguageEnum.ES]: `Este mes hay ${spent} en gastos registrados.`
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

    const spent = firstAmount(result.rows.at(0) ?? [], 'spent', language);

    if (!isNotEmptyString(spent)) {
        return null;
    }

    const current = currentMonthAnswer(spent, language);

    if (result.rows.length === 1) {
        return current;
    }

    const average = firstAmount(result.summary, 'average_spent_per_month', language);
    const peak = firstAmount(result.summary, 'peak_spent', language);
    const date = parseISO(firstValue(result.summary, 'peak_month'));

    if (!isNotEmptyString(average) || !isNotEmptyString(peak) || !isValid(date)) {
        return null;
    }

    const month = new Intl.DateTimeFormat(language, { month: 'long' }).format(date);
    const answers = {
        [LanguageEnum.EN]: `Among full months, ${month} had the highest spending at ${peak}. The average for those months was ${average}.`,
        [LanguageEnum.UK]: `Найбільші витрати за повний місяць — ${peak} (${month}). У середньому — ${average} на місяць.`,
        [LanguageEnum.DE]: `Von den abgeschlossenen Monaten waren die Ausgaben im ${month} mit ${peak} am höchsten. Der Monatsdurchschnitt lag bei ${average}.`,
        [LanguageEnum.FR]: `Sur les mois complets, le maximum est atteint en ${month} avec ${peak}. La moyenne est de ${average}.`,
        [LanguageEnum.ES]: `Entre los meses completos, ${month} tuvo el mayor gasto, con ${peak}. La media fue de ${average}.`
    } satisfies Record<LanguageEnum, string>;

    return `${answers[language]} ${current}`;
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
