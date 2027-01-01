import { BudgetPaceStatusEnum } from '@budgie/budget';
import { LanguageEnum } from '@budgie/contracts';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';

import { localizeFinanceResult } from './localize-finance-result.util';

import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';

const budgetDeductions = ({ get, language }: ReturnType<typeof localizeFinanceResult>) => {
    const upcoming = get('upcoming');
    const reserved = get('reserved');
    const messages = {
        [LanguageEnum.EN]: [`${upcoming} in expected bills`, `${reserved} set aside`, ' and '],
        [LanguageEnum.UK]: [`очікувані платежі на ${upcoming}`, `резерв у ${reserved}`, ' та '],
        [LanguageEnum.DE]: [`erwarteten Zahlungen von ${upcoming}`, `Rücklagen von ${reserved}`, ' und '],
        [LanguageEnum.FR]: [`${upcoming} de paiements prévus`, `${reserved} de réserves`, ' et '],
        [LanguageEnum.ES]: [`${upcoming} en pagos previstos`, `${reserved} en reservas`, ' y ']
    } satisfies Record<LanguageEnum, readonly [string, string, string]>;
    const [bills, reserves, separator] = messages[language];
    const hasReserves = isNotEmptyString(reserved);
    const deductions = [isNotEmptyString(upcoming) && bills, hasReserves && reserves].filter(isNotEmptyString).join(separator);

    return { deductions, hasReserves };
};

const budgetRemainder = (left: string, data: ReturnType<typeof localizeFinanceResult>) => {
    const short = left.startsWith('-');
    const amount = short ? left.slice(1) : left;
    const date = data.periodEnd();
    const { deductions, hasReserves } = budgetDeductions(data);
    const hasDeductions = isNotEmptyString(deductions);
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
                : `Mit ${deductions} lägst du${isNotEmptyString(date) ? ` am ${date}` : ''} ${amount} über dem Budget`,
            `Du hast das Budget um ${amount} überschritten`,
            billsOverBudget ? '' : ` bis zum ${date}`
        ],
        [LanguageEnum.FR]: [
            `${hasDeductions ? `Avec ${deductions}, il` : 'Il'} vous reste ${amount}`,
            `Avec ${deductions}, il manquerait ${amount} dans votre budget`,
            `Vous avez dépassé votre budget de ${amount}`,
            ` jusqu’au ${date}`
        ],
        [LanguageEnum.ES]: [
            `${hasDeductions ? `Con ${deductions}, te` : 'Te'} quedan ${amount}`,
            `Con ${deductions}, faltarían ${amount} en tu presupuesto`,
            `Has superado tu presupuesto en ${amount}`,
            ` hasta el ${date}`
        ]
    } satisfies Record<LanguageEnum, readonly [string, string, string, string]>;
    const [remaining, shortfall, exceeded, horizon] = messages[data.language];
    const deficit = hasDeductions ? shortfall : exceeded;
    const showHorizon = isNotEmptyString(date) && (!short || hasDeductions);

    return { impact: `${short ? deficit : remaining}${showHorizon ? horizon : ''}.`, hasDeductions };
};

const budgetMessages = (language: LanguageEnum, spent: string, limit: string, projectedOver: string) => {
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
            details: `Vous avez dépensé ${spent} sur ${limit}.`,
            [BudgetPaceStatusEnum.ON_TRACK]: 'Vous restez dans votre budget selon les prévisions.',
            [BudgetPaceStatusEnum.AHEAD]: `À ce rythme, vous risquez de dépasser votre budget de ${projectedOver}.`,
            [BudgetPaceStatusEnum.OVER]: 'Vous avez déjà dépassé votre budget.',
            [BudgetPaceStatusEnum.TOO_EARLY]: 'Vous respectez votre budget pour le moment, mais il est trop tôt pour une prévision.'
        },
        [LanguageEnum.ES]: {
            details: `Has gastado ${spent} de ${limit}.`,
            [BudgetPaceStatusEnum.ON_TRACK]: 'Según la previsión, te mantendrás dentro del presupuesto.',
            [BudgetPaceStatusEnum.AHEAD]: `A este ritmo, se prevé que superes el presupuesto en ${projectedOver}.`,
            [BudgetPaceStatusEnum.OVER]: 'Ya has superado el presupuesto.',
            [BudgetPaceStatusEnum.TOO_EARLY]: 'Por ahora estás dentro del presupuesto, pero es pronto para hacer una previsión.'
        }
    } satisfies Record<LanguageEnum, Record<BudgetPaceStatusEnum | 'details', string>>;

    return messages[language];
};

const budgetAnswer = (data: ReturnType<typeof localizeFinanceResult>): string | null => {
    const { get, result, language } = data;
    const status = result.budgetPace;
    const left = get('left');
    const spent = get('spent');
    const limit = get('limit');
    const projectedOver = get('projected_over');

    if (
        !isDefined(status) ||
        !isNotEmptyString(left) ||
        !isNotEmptyString(spent) ||
        !isNotEmptyString(limit) ||
        (status === BudgetPaceStatusEnum.AHEAD && !isNotEmptyString(projectedOver))
    ) {
        return null;
    }

    const message = budgetMessages(language, spent, limit, projectedOver);
    const { impact, hasDeductions } = budgetRemainder(left, data);
    const alreadyOver = status === BudgetPaceStatusEnum.OVER && hasDeductions;

    return left.startsWith('-') && status !== BudgetPaceStatusEnum.AHEAD
        ? [alreadyOver && message[status], impact, message.details].filter(isNotEmptyString).join(' ')
        : `${message[status]} ${message.details} ${impact}`;
};

const categoryAnswer = ({ get, rows, categoryShare, text }: ReturnType<typeof localizeFinanceResult>): string | null => {
    const first = rows.at(0);
    const amount = first?.('amount');
    const title = first?.('name');
    const total = get('total');
    const share = categoryShare();

    if (!isNotEmptyString(amount) || !isNotEmptyString(title) || !isNotEmptyString(total)) {
        return null;
    }

    if (isNotEmptyString(share)) {
        return text(
            `${title} is your biggest category this month at ${amount}, or ${share} of your ${total} in spending.`,
            `Найбільше витрат цього місяця в категорії «${title}» — ${amount}. Це ${share} від загальної суми витрат ${total}.`,
            `Diesen Monat hast du mit ${amount} am meisten für „${title}“ ausgegeben. Das sind ${share} deiner Gesamtausgaben von ${total}.`,
            `Ce mois-ci, « ${title} » arrive en tête avec ${amount}, soit ${share} de vos dépenses totales de ${total}.`,
            `Este mes, la categoría con más gasto es «${title}», con ${amount}. Es el ${share} del gasto total de ${total}.`
        );
    }

    return text(
        `${title} is your biggest category this month at ${amount}. Total spending is ${total}.`,
        `Найбільше витрат цього місяця в категорії «${title}» — ${amount}. Загалом витрачено ${total}.`,
        `Diesen Monat hast du mit ${amount} am meisten für „${title}“ ausgegeben. Insgesamt waren es ${total}.`,
        `Ce mois-ci, « ${title} » arrive en tête avec ${amount} sur un total de ${total}.`,
        `Este mes, la categoría con más gasto es «${title}», con ${amount} de un total de ${total}.`
    );
};

const billsAnswer = ({ get, text }: ReturnType<typeof localizeFinanceResult>): string | null => {
    const count = get('due_count_next_14_days');

    if (count === '0') {
        return text(
            'No recurring bills are expected in the next 14 days.',
            'У найближчі 14 днів не очікується регулярних платежів.',
            'In den nächsten 14 Tagen werden keine regelmäßigen Zahlungen erwartet.',
            'Aucune facture récurrente prévue dans les 14 prochains jours.',
            'No hay pagos periódicos previstos en los próximos 14 días.'
        );
    }

    const total = get('due_total');
    const name = get('name');
    const due = get('due');

    if (!/^[1-9]\d*$/u.test(count) || !isNotEmptyString(total) || !isNotEmptyString(name) || !isNotEmptyString(due)) {
        return null;
    }

    if (count === '1') {
        return text(
            `${count} recurring bill is expected in the next 14 days, ${total} for ${name} on ${due}.`,
            `У найближчі 14 днів очікується один регулярний платіж — ${total} за ${name} ${due}.`,
            `In den nächsten 14 Tagen wird ${count} Zahlung erwartet, ${total} für ${name} am ${due}.`,
            `Dans les 14 prochains jours, ${count} paiement est prévu pour ${name}, soit ${total} le ${due}.`,
            `Se prevé ${count} pago en los próximos 14 días, de ${total} por ${name} el ${due}.`
        );
    }

    return text(
        `${count} recurring bills totaling ${total} are expected in the next 14 days. First up is ${name} on ${due}.`,
        `Очікувана сума платежів за наступні 14 днів — ${total} (усього ${count}). Перший — ${name}, ${due}.`,
        `In den nächsten 14 Tagen werden ${count} Zahlungen über insgesamt ${total} erwartet. Als Erstes steht ${name} am ${due} an.`,
        `${count} paiements sont prévus dans les 14 prochains jours pour un total de ${total}. Le premier concerne ${name} le ${due}.`,
        `Se prevén ${count} pagos por un total de ${total} en los próximos 14 días. El primero es ${name}, el ${due}.`
    );
};

const completedMonths = ({ get, text }: ReturnType<typeof localizeFinanceResult>) => {
    const average = get('average_spent_per_month');
    const peak = get('peak_spent');
    const month = get('peak_month');

    if (!isNotEmptyString(average) || !isNotEmptyString(peak) || !isNotEmptyString(month)) {
        return null;
    }

    return text(
        `Among full months, ${month} had the highest spending at ${peak}. The average for those months was ${average}.`,
        `Найбільші витрати за повний місяць — ${peak} (${month}). У середньому — ${average} на місяць.`,
        `Von den abgeschlossenen Monaten waren die Ausgaben im ${month} mit ${peak} am höchsten. Der Monatsdurchschnitt lag bei ${average}.`,
        `Sur les mois complets, le maximum est atteint en ${month} avec ${peak}. La moyenne est de ${average}.`,
        `Entre los meses completos, ${month} tuvo el mayor gasto, con ${peak}. La media fue de ${average}.`
    );
};

const trendAnswer = (data: ReturnType<typeof localizeFinanceResult>): string | null => {
    const { rows, text } = data;
    const spent = rows.at(0)?.('spent');

    if (!isNotEmptyString(spent)) {
        return null;
    }

    const current = text(
        `${spent} is recorded for this month.`,
        `За цей місяць зафіксовано витрат на ${spent}.`,
        `Für diesen Monat sind ${spent} erfasst.`,
        `Les dépenses enregistrées ce mois-ci s’élèvent à ${spent}.`,
        `Este mes hay ${spent} en gastos registrados.`
    );

    if (rows.length === 1) {
        return current;
    }

    const previous = completedMonths(data);

    return isDefined(previous) ? `${previous} ${current}` : null;
};

export const formatFinanceStarterAnswer = (
    tool: FinanceChatToolEnum,
    result: FinanceToolResultInterface,
    language: LanguageEnum
): string | null => {
    const data = localizeFinanceResult(result, language);
    const notice = data.starterNotice(tool);

    if (isDefined(notice)) {
        return notice;
    }

    switch (tool) {
        case FinanceChatToolEnum.SPENDING_SUMMARY:
            return categoryAnswer(data);
        case FinanceChatToolEnum.BUDGET_STATUS:
            return budgetAnswer(data);
        case FinanceChatToolEnum.RECURRING_CHARGES:
            return billsAnswer(data);
        case FinanceChatToolEnum.SPENDING_TREND:
            return trendAnswer(data);
        case FinanceChatToolEnum.COMPARE_PERIODS:
        case FinanceChatToolEnum.FIND_TRANSACTIONS:
        case FinanceChatToolEnum.ACCOUNT_BALANCES:
        case FinanceChatToolEnum.MONEY_CHECK:
        case FinanceChatToolEnum.SAVINGS_PLAN:
        default:
            return null;
    }
};
