import { BudgetPaceStatusEnum } from '@budgie/budget';

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { FinanceChatToolEnum } from '../../engine/enum/finance-chat-tool.enum';
import { isPlainRecord } from '../../engine/type-guard/is-plain-record.type-guard';
import {
    FINANCE_TOOL_ACCOUNT_FLAG,
    FINANCE_TOOL_FLAG_SEPARATOR,
    FINANCE_TOOL_NOTE,
    FINANCE_TOOL_VALUE
} from '../constant/finance-tool-text.constant';
import { FinanceGroupByEnum } from '../enum/finance-group-by.enum';

import { formatFinanceStarterAnswer } from './format-finance-starter-answer.util';
import { localizeFinanceResult } from './localize-finance-result.util';

import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';
import type { LanguageEnum } from '@budgie/contracts';

const line = (...parts: readonly unknown[]) => parts.filter(isNotEmptyString).join(' · ');
const lines = (...parts: readonly unknown[]) => parts.filter(isNotEmptyString).join('\n');

const context = (result: FinanceToolResultInterface, tool: FinanceChatToolEnum, language: LanguageEnum) => {
    const data = localizeFinanceResult(result, language);
    const periods = data.periodLabels();
    const starter = () => formatFinanceStarterAnswer(tool, result, language);
    return { ...data, ...data.labels(), note: result.note, period: periods.join(' · '), periods, starter };
};

const compare = ({ get, periods, rows, income, spent, changes }: ReturnType<typeof context>) => {
    const [current, previous] = periods;
    const percent = get('change_percent');

    return (
        get('current') &&
        get('previous') &&
        lines(
            line(get('kind') === 'income' ? income : spent, get('change'), percent !== FINANCE_TOOL_VALUE.NO_PERCENT && percent),
            line(current, get('current')),
            line(previous, get('previous')),
            isNotEmptyArray(rows) && changes,
            ...rows.map(row => `${row('category')} ${row('change')}`)
        )
    );
};

const summary = (data: ReturnType<typeof context>, input: unknown, filtered: boolean) => {
    const { get, text, rows, period, starter, income, spent, result } = data;
    const requestedGroupBy = isPlainRecord(input) ? input['groupBy'] : null;
    const group = get('group_by') || requestedGroupBy;
    const groups = new Map<unknown, string>([
        [FinanceGroupByEnum.ACCOUNT, text('By account', 'За рахунками', 'Nach Konto', 'Par compte', 'Por cuenta')],
        [FinanceGroupByEnum.TAG, text('By tag', 'За мітками', 'Nach Tag', 'Par étiquette', 'Por etiqueta')],
        [FinanceGroupByEnum.MERCHANT, text('By merchant', 'За продавцями', 'Nach Händler', 'Par commerce', 'Por comercio')]
    ]);
    const category = text('By category', 'За категоріями', 'Nach Kategorie', 'Par catégorie', 'Por categoría');
    const heading = filtered ? groups.get(group) : (groups.get(group) ?? category);
    const showGroups =
        isNotEmptyArray(rows) &&
        (!filtered || rows.length > 1 || (groups.has(requestedGroupBy) && rows[0]('name') !== result.resolvedNames[0]));

    if (!isDefined(group) && !filtered && isDefined(result.topCategoryShare)) {
        return starter();
    }

    return (
        get('total') &&
        lines(
            line(get('kind') === 'income' ? income : spent, get('total'), period),
            showGroups && heading,
            showGroups && lines(...rows.slice(0, 5).map(row => line(row('name'), row('amount')))),
            rows.length > 5 && '…'
        )
    );
};

const trend = ({ get, text, rows, starter, income, spent, left }: ReturnType<typeof context>) => {
    const average = text('Monthly averages', 'У середньому за місяць', 'Monatsmittel', 'Moyennes mensuelles', 'Medias mensuales');
    const earnings = get('average_income_per_month', income);
    const remainder = get('average_left_over_per_month', left);
    const [share] = get('left_over_share').split(' ');
    const ofIncome = text('of income', 'доходу', 'des Einkommens', 'des revenus', 'de los ingresos');

    return lines(
        starter(),
        earnings && line(average, earnings, remainder, share && `${share} ${ofIncome}`),
        rows.length > 1 && line(spent, ...rows.map(row => `${row('month')} ${row('spent')}`))
    );
};

const budget = ({ get, text, rows, starter, left }: ReturnType<typeof context>) => {
    const daily = text('Per day', 'На день', 'Pro Tag', 'Par jour', 'Al día');
    const over = text('Over limit', 'Ліміт перевищено', 'Über dem Limit', 'Limite dépassée', 'Límite superado');
    const forecast = text('Projected excess', 'Прогноз перевитрати', 'Prognose über Limit', 'Dépassement prévu', 'Exceso previsto');
    const overPace: string = BudgetPaceStatusEnum.OVER;
    const risks = rows.map(row => {
        const warning = row('pace') === overPace ? over : row('projected_over', forecast);

        return warning && line(row('category'), warning, row('left', left));
    });
    const answer = starter();

    return isDefined(answer) ? lines(answer, get('can_spend_per_day', daily), ...risks) : null;
};

const recurring = ({ text, get, rows, starter, note, rateWarning }: ReturnType<typeof context>) => {
    const monthly = text('Monthly bills', 'Платежі за місяць', 'Monatliche Zahlungen', 'Paiements mensuels', 'Pagos mensuales');
    const estimate = text('Includes estimates', 'Є оцінки', 'Mit Schätzwerten', 'Estimations incluses', 'Incluye estimaciones');
    const total = get('monthly_total', monthly);

    if (note === FINANCE_TOOL_NOTE.MISSING_MONTHLY_RATES) {
        return lines(starter(), line(monthly, rateWarning));
    }

    return lines(
        starter(),
        total && line(total, note === FINANCE_TOOL_NOTE.AVERAGED_BILLS && estimate),
        ...rows.slice(0, 6).map(row => line(row('name'), row('per_month'))),
        rows.length > 6 && '…'
    );
};

const transactions = ({ rows, text, note, period, income, spent, largest }: ReturnType<typeof context>, input: unknown) => {
    const heading = isPlainRecord(input) && input['largest'] === true && largest;
    const extra = text('More matches…', 'Є ще збіги…', 'Weitere Treffer…', 'Autres résultats…', 'Más resultados…');
    const items = rows.map(row => line(row('date'), row('title'), row('type') === 'income' ? income : spent, row('amount'), row('inBase')));

    return isNotEmptyArray(rows) ? lines(line(heading, period), ...items, note === FINANCE_TOOL_NOTE.MORE_MATCHES && extra) : null;
};

const assets = ({ text, get, bank, saved, active }: ReturnType<typeof context>) => {
    const crypto = get('in_crypto', text('Crypto', 'Криптовалюта', 'Krypto', 'Crypto', 'Cripto'));
    const stocks = get('in_stocks', text('Stocks', 'Акції', 'Aktien', 'Actions', 'Acciones'));
    const totals = line(get('in_bank_and_cash', bank), get('in_savings', saved), crypto, stocks);

    return lines(
        get('net_worth', text('Net worth', 'Чисті активи', 'Nettovermögen', 'Patrimoine net', 'Patrimonio neto')),
        totals && active,
        totals
    );
};

const accounts = (data: ReturnType<typeof context>) => {
    const { text, rows } = data;
    const debt = text('Outstanding', 'Борг', 'Offen', 'Encours', 'Pendiente');
    const flags = new Map<string, string>([
        [FINANCE_TOOL_ACCOUNT_FLAG.INACTIVE, text('inactive', 'неактивний', 'inaktiv', 'inactif', 'inactiva')],
        [FINANCE_TOOL_ACCOUNT_FLAG.SHARED, text('shared', 'спільний', 'geteilt', 'partagé', 'compartida')],
        [FINANCE_TOOL_ACCOUNT_FLAG.NOT_VALUED, text('no rate', 'немає курсу', 'Kurs fehlt', 'sans taux', 'sin tipo de cambio')],
        [FINANCE_TOOL_ACCOUNT_FLAG.EXCLUDED_FROM_NET_WORTH, text('excluded', 'виключено', 'ausgenommen', 'exclu', 'excluida')]
    ]);
    const balances = rows.map(row => {
        const markers = row('flags')
            .split(FINANCE_TOOL_FLAG_SEPARATOR)
            .map(flag => flags.get(flag));

        return line(row('name'), row('balance'), row('inBase'), row('debt_outstanding', debt), ...markers);
    });

    return lines(assets(data), ...balances);
};

const coverage = ({ text, get, left, bank, saved }: ReturnType<typeof context>) => {
    const price = text('Price', 'Ціна', 'Preis', 'Prix', 'Precio');
    const before = text('Before bills', 'До сплати рахунків', 'Vor Abzug der Rechnungen', 'Avant les factures', 'Antes de pagar facturas');
    const covered = text('Covered', 'Коштів вистачає', 'Gedeckt', 'Couvert', 'Cubierto');
    const savings = text(
        'Only with savings',
        'Лише із заощадженнями',
        'Nur mit Ersparnissen',
        'Avec votre épargne uniquement',
        'Solo con ahorros'
    );
    const short = text('Shortfall', 'Бракує', 'Fehlbetrag', 'Manque', 'Faltan');

    return lines(
        get('price', price),
        line(before, get('in_bank_and_cash', bank), get('in_savings', saved)),
        get('bank_and_cash_after') && line(covered, bank, get('bank_and_cash_after', left)),
        get('short_in_bank_and_cash') && line(bank, get('short_in_bank_and_cash', short)),
        get('savings_after') && line(savings, saved, get('savings_after', left)),
        get('still_missing', short)
    );
};

const runway = ({ get, text, note, months, bank }: ReturnType<typeof context>) => {
    const scope =
        get('runway_scope') === FINANCE_TOOL_VALUE.RUNWAY_WITH_CRYPTO &&
        text('incl. crypto', 'з крипто', 'inkl. Krypto', 'avec crypto', 'con cripto');
    const loss = text('Without income', 'Без доходу', 'Ohne Einkommen', 'Sans revenu', 'Sin ingresos');
    const saved = text('with savings', 'із заощадженнями', 'inkl. Ersparnisse', 'épargne comprise', 'con ahorros');
    const excluded = text('without savings', 'без заощаджень', 'ohne Ersparnisse', 'hors épargne', 'sin ahorros');
    const lasts = text('At current income', 'З поточним доходом', 'Mit Einkommen', 'Avec revenus', 'Con ingresos');
    const covered = text('Income covers spending.', 'Доходу досить.', 'Einkommen reicht.', 'Revenus suffisants.', 'Ingresos suficientes.');
    const duration = get('months_money_lasts');

    return lines(
        get('months_without_income') && line(loss, saved, months(get('months_without_income')), scope),
        get('months_without_income_or_savings') && line(loss, excluded, months(get('months_without_income_or_savings')), scope),
        note === FINANCE_TOOL_NOTE.INCOME_COVERS_SPENDING && covered,
        duration && line(lasts, bank, months(duration), get('runs_out'), scope)
    );
};

const health = (data: ReturnType<typeof context>) => {
    const { get, text, rows, note, income, spent, left, history } = data;
    const month = text('Monthly', 'За місяць', 'Monatlich', 'Par mois', 'Al mes');
    const debt = get('debts_owed', text('Debt', 'Борг', 'Schulden', 'Dettes', 'Deuda'));
    const after = text('After repayment', 'Після погашення', 'Nach Tilgung', 'Après remboursement', 'Tras pagar');
    const grew = text(
        'Last month vs prior 3-month average',
        'Минулий місяць до середнього за попередні 3',
        'Vormonat zum Schnitt der 3 Monate davor',
        'Mois dernier vs moyenne des 3 précédents',
        'Último mes frente a la media de los 3 anteriores'
    );

    return lines(
        assets(data),
        line(debt, get('left_if_debts_paid', `${after} (${data.bank} + ${data.saved})`)),
        note === FINANCE_TOOL_NOTE.RUNWAY_NEEDS_HISTORY && history,
        get('monthly_income') && line(month, get('monthly_income', income), get('monthly_spending', spent), get('monthly_left_over', left)),
        runway(data),
        isNotEmptyArray(rows) && line(grew, ...rows.map(row => `${row('grew')} +${row('more')}`))
    );
};

const plan = ({ get, text, note, months, history }: ReturnType<typeof context>) => {
    const target = get('target', text('Target', 'Мета', 'Ziel', 'Objectif', 'Meta'));
    const saved = get('saved_now', text('Saved', 'Накопичено', 'Gespart', 'Épargné', 'Ahorrado'));
    const reached = text('Target reached.', 'Мети досягнуто.', 'Ziel erreicht.', 'Objectif atteint.', 'Meta alcanzada.');
    const missing = get('missing', text('Still needed', 'Бракує', 'Fehlen', 'Manque', 'Faltan'));
    const none = text('No monthly surplus.', 'Немає залишку.', 'Kein Monatsplus.', 'Aucun surplus mensuel.', 'Sin excedente mensual.');
    const surplus = text(
        'Saving all surplus',
        'Якщо відкладати весь залишок',
        'Wenn du den gesamten Überschuss sparst',
        'En épargnant tout le surplus',
        'Ahorrando todo el excedente'
    );
    const monthly = get('saved_per_month', text('Per month', 'На місяць', 'Pro Monat', 'Par mois', 'Al mes'));
    const required = get('required_per_month', text('Required monthly', 'На місяць треба', 'Monatssoll', 'Requis/mois', 'Cuota al mes'));
    const meetsDeadline = get('meets_deadline');
    const onTime = text('On time', 'Вчасно', 'Fristgerecht', 'À temps', 'A tiempo');
    const late = text('Late', 'Із запізненням', 'Zu spät', 'En retard', 'Tarde');
    const duration =
        get('months_needed') === FINANCE_TOOL_VALUE.OVER_CENTURY
            ? text('>100 years', '>100 років', '>100 Jahre', '>100 ans', '>100 años')
            : months(get('months_needed'));

    return (
        target &&
        saved &&
        lines(
            line(target, saved, get('missing') === FINANCE_TOOL_VALUE.TARGET_REACHED ? reached : missing),
            note === FINANCE_TOOL_NOTE.RUNWAY_NEEDS_HISTORY && history,
            note === FINANCE_TOOL_NOTE.NOTHING_LEFT_TO_SAVE && none,
            note === FINANCE_TOOL_NOTE.ASSUMES_SAVING_SURPLUS && surplus,
            monthly && line(monthly, duration, get('reached_in')),
            get('deadline_months') &&
                line(months(get('deadline_months')), required, meetsDeadline && (meetsDeadline === FINANCE_TOOL_VALUE.YES ? onTime : late))
        )
    );
};

export const formatFinanceResult = (
    result: FinanceToolResultInterface,
    tool: FinanceChatToolEnum,
    language: LanguageEnum,
    input?: unknown
): string | null => {
    const data = context(result, tool, language);

    if (isDefined(data.missingRates)) {
        return data.missingRates;
    }

    const empty = data.unavailable();
    const names = result.resolvedNames.join(' · ').replaceAll(/\s+/gu, ' ');

    if (isDefined(empty)) {
        return lines(line(names, data.period), empty);
    }

    const answers = {
        [FinanceChatToolEnum.SPENDING_SUMMARY]: () => summary(data, input, isNotEmptyString(names)),
        [FinanceChatToolEnum.COMPARE_PERIODS]: () => compare(data),
        [FinanceChatToolEnum.SPENDING_TREND]: () => trend(data),
        [FinanceChatToolEnum.BUDGET_STATUS]: () => budget(data),
        [FinanceChatToolEnum.RECURRING_CHARGES]: () => recurring(data),
        [FinanceChatToolEnum.FIND_TRANSACTIONS]: () => transactions(data, input),
        [FinanceChatToolEnum.ACCOUNT_BALANCES]: () => accounts(data),
        [FinanceChatToolEnum.MONEY_CHECK]: () => (isNotEmptyString(data.get('price')) ? coverage(data) : health(data)),
        [FinanceChatToolEnum.SAVINGS_PLAN]: () => plan(data)
    } satisfies Record<FinanceChatToolEnum, () => string | null>;
    const answer = answers[tool]();

    return isNotEmptyString(answer) ? lines(names, answer) : null;
};
