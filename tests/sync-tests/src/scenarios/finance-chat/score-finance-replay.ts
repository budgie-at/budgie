import { deepStrictEqual, ok } from 'node:assert/strict';

import { LanguageEnum, SpendingKindEnum, convertToMicroUnits } from '@budgie/contracts';
import { FinanceChatToolEnum, FinanceChatVisualKindEnum, FinanceInsightKindEnum } from '@budgie/finance-chat';

import { isDefined } from '@rnw-community/shared';

import { REPLAY_LABELS } from './finance-replay-cases';

import type { ReplayCase } from './finance-replay-cases';
import type { FinanceChatSourceInterface } from '@budgie/finance-chat';

const localizedClarification = {
    [LanguageEnum.EN]: /full question|one category/iu,
    [LanguageEnum.UK]: /запитання повністю|одну категорію/iu,
    [LanguageEnum.DE]: /vollständige Frage|eine Kategorie/iu,
    [LanguageEnum.FR]: /question complète|une catégorie/iu,
    [LanguageEnum.ES]: /pregunta completa|una categoría/iu
} satisfies Record<LanguageEnum, RegExp>;

const categoryClarification = {
    [LanguageEnum.EN]: /exact category name/iu,
    [LanguageEnum.UK]: /точною назвою категорії/iu,
    [LanguageEnum.DE]: /genauen Kategorienamen/iu,
    [LanguageEnum.FR]: /nom exact de la catégorie/iu,
    [LanguageEnum.ES]: /nombre exacto de la categoría/iu
} satisfies Record<LanguageEnum, RegExp>;

const merchantCollision = {
    [LanguageEnum.EN]: /both a merchant and an expense category\. I can’t calculate this cut\.$/u,
    [LanguageEnum.UK]: /і продавцю, і категорії витрат\. Не можу розрахувати таке скорочення витрат\.$/u,
    [LanguageEnum.DE]: /Händler als auch zu einer Ausgabenkategorie\. Ich kann diese Kürzung nicht berechnen\.$/u,
    [LanguageEnum.FR]: /commerçant et à une catégorie de dépenses\. Je ne peux pas calculer cette réduction\.$/u,
    [LanguageEnum.ES]: /comercio como a una categoría de gastos\. No puedo calcular este recorte\.$/u
} satisfies Record<LanguageEnum, RegExp>;

const expectedCopy = {
    [LanguageEnum.EN]: {
        netDelta: 'Change in savings',
        incomeDelta: 'Change in income',
        spendingDelta: 'Change in spending',
        gain: 'Additional savings',
        projected: 'Hypothetical savings',
        savedMore: /You saved .* more\. Income was unchanged and spending fell by/u,
        savedLess: /You saved .* less\. Income was unchanged and spending rose by/u,
        comparison: ' than at this point last month',
        net: 'Savings',
        spending: 'Original category spending',
        actual: 'Actual savings',
        outcome: /^You would save (.+) more, bringing net savings to (.+)\.$/u,
        condition: 'all else unchanged',
        history: 'income minus spending',
        exclusion: 'Excludes the hypothetical cut.'
    },
    [LanguageEnum.UK]: {
        netDelta: 'Зміна заощаджень',
        incomeDelta: 'Зміна доходів',
        spendingDelta: 'Зміна витрат',
        gain: 'Додаткові заощадження',
        projected: 'Гіпотетичні заощадження',
        savedMore: /Заощадження зросли на .* Доходи не змінилися, а витрати зменшилися на/u,
        savedLess: /Заощадження зменшилися на .* Доходи не змінилися, а витрати зросли на/u,
        comparison: ' порівняно з тим самим періодом минулого місяця',
        net: 'Заощадження',
        spending: 'Початкові витрати в категорії',
        actual: 'Фактичні заощадження',
        outcome: /^Ви заощадили б на (.+) більше\. Загалом заощадження становили б (.+)\.$/u,
        condition: 'решта без змін',
        history: 'доходи мінус витрати',
        exclusion: 'Без урахування гіпотетичного скорочення витрат.'
    },
    [LanguageEnum.DE]: {
        netDelta: 'Änderung der Ersparnisse',
        incomeDelta: 'Änderung der Einnahmen',
        spendingDelta: 'Änderung der Ausgaben',
        gain: 'Zusätzliche Ersparnisse',
        projected: 'Hypothetische Ersparnisse',
        savedMore: /Ersparnisse stiegen um .* Die Einnahmen blieben gleich und die Ausgaben sanken um/u,
        savedLess: /Ersparnisse sanken um .* Die Einnahmen blieben gleich und die Ausgaben stiegen um/u,
        comparison: ' im Vergleich zum gleichen Zeitraum im Vormonat',
        net: 'Ersparnisse',
        spending: 'Ursprüngliche Kategorieausgaben',
        actual: 'Tatsächliche Ersparnisse',
        outcome: /^Du würdest (.+) mehr sparen\. Deine Ersparnisse lägen dann bei (.+)\.$/u,
        condition: 'alles andere bleibt gleich',
        history: 'Einnahmen minus Ausgaben',
        exclusion: 'Die hypothetische Kürzung ist nicht eingerechnet.'
    },
    [LanguageEnum.FR]: {
        netDelta: 'Variation de l’épargne',
        incomeDelta: 'Variation des revenus',
        spendingDelta: 'Variation des dépenses',
        gain: 'Épargne supplémentaire',
        projected: 'Épargne hypothétique',
        savedMore: /épargne a augmenté de .* Vos revenus sont restés stables et vos dépenses ont baissé de/u,
        savedLess: /épargne a baissé de .* Vos revenus sont restés stables et vos dépenses ont augmenté de/u,
        comparison: ' par rapport à la même période du mois dernier',
        net: 'Épargne',
        spending: 'Dépenses initiales de la catégorie',
        actual: 'Épargne réelle',
        outcome: /^Vous économiseriez (.+) de plus, ce qui porterait votre épargne à (.+)\.$/u,
        condition: 'sans autre changement',
        history: 'revenus moins dépenses',
        exclusion: 'La réduction hypothétique est exclue.'
    },
    [LanguageEnum.ES]: {
        netDelta: 'Cambio en el ahorro',
        incomeDelta: 'Cambio en los ingresos',
        spendingDelta: 'Cambio en los gastos',
        gain: 'Ahorro adicional',
        projected: 'Ahorro hipotético',
        savedMore: /ahorro aumentó en .* Tus ingresos no cambiaron y tus gastos disminuyeron en/u,
        savedLess: /ahorro disminuyó en .* Tus ingresos no cambiaron y tus gastos aumentaron en/u,
        comparison: ' respecto al mismo periodo del mes pasado',
        net: 'Ahorros',
        spending: 'Gasto original en la categoría',
        actual: 'Ahorro real',
        outcome: /^Ahorrarías (.+) más y tu ahorro neto sería de (.+)\.$/u,
        condition: 'sin otros cambios',
        history: 'ingresos menos gastos',
        exclusion: 'Se excluye el recorte hipotético.'
    }
} satisfies Record<LanguageEnum, Record<string, string | RegExp>>;

const UNEQUAL_PERIOD_NOTE = {
    [LanguageEnum.EN]: 'The periods cover different numbers of days.',
    [LanguageEnum.UK]: 'Періоди мають різну кількість днів.',
    [LanguageEnum.DE]: 'Die Zeiträume sind unterschiedlich lang.',
    [LanguageEnum.FR]: 'Les périodes ne comptent pas le même nombre de jours.',
    [LanguageEnum.ES]: 'Los periodos tienen distinta duración.'
} satisfies Record<LanguageEnum, string>;

const months = ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31', '2026-06-15'];
const noon = (day: string) => new Date(`${day}T12:00:00`);
const interval = (month: number, partial: boolean) => {
    const end = months[month - 1];
    const start = end.slice(0, -2);

    return `${start}01..${partial ? `${start}15` : end}`;
};

export const verifyAmounts = (text: string, amounts: readonly string[]) => {
    deepStrictEqual(
        text.match(/\p{Sc}/gu) ?? [],
        amounts.map(amount => amount.match(/\p{Sc}/u)?.[0])
    );
    deepStrictEqual(text.replaceAll('−', '-').match(/[+-]?\p{Sc}\d+(?:[,.\u00A0\u202F]\d{3})*[,.]\d{2}(?!\d)/gu) ?? [], amounts);
};

const createScorer = (language: LanguageEnum, text: string, sources: readonly FinanceChatSourceInterface[]) => {
    const copy = expectedCopy[language];
    const digits = new Intl.NumberFormat(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const dates = new Intl.DateTimeFormat(language, { year: 'numeric', month: 'long', day: 'numeric' });
    const compactDates = new Intl.DateTimeFormat(language, { year: 'numeric', month: 'short', day: 'numeric' });
    const date = (day: string) => dates.format(noon(day));
    const money = (amount: number) => `€${digits.format(Math.abs(amount))}`;
    const total = (amount: number) => `${amount < 0 ? '-' : ''}${money(amount)}`;
    const signed = (amount: number) => `${amount > 0 ? '+' : ''}${total(amount)}`;
    const rangeLabel = (period: string) => {
        const [from, to] = period.split('..');

        return compactDates.formatRange(noon(from), noon(to));
    };
    const row = (title: string, value: number, change = false) => ({
        title,
        amount: convertToMicroUnits(value),
        limit: null,
        formatted: change ? signed(value) : total(value)
    });
    const verifyTable = (tableSummary: string, rows: readonly ReturnType<typeof row>[]) => {
        deepStrictEqual(sources[0].table, undefined);
        deepStrictEqual(sources[0].visual, {
            kind: FinanceChatVisualKindEnum.AMOUNTS,
            currencyCode: 'EUR',
            symbol: '€',
            tableSummary,
            rows
        });
    };
    const verifySource = (
        tool: FinanceChatToolEnum,
        periods: readonly string[],
        names: readonly string[],
        kind?: FinanceInsightKindEnum
    ) => {
        deepStrictEqual(sources.length, 1);
        const [source] = sources;
        deepStrictEqual(source.tool, tool);
        deepStrictEqual(source.insightKind, kind);
        deepStrictEqual(source.resolvedNames, names);
        deepStrictEqual(source.resolvedPeriod, periods.join(' vs '));
        let previousPosition = -1;
        deepStrictEqual(
            source.periods,
            periods.map(period => {
                const [from, to] = period.split('..');
                const range = isDefined(kind) ? compactDates.formatRange(noon(from), noon(to)) : `${date(from)} – ${date(to)}`;
                const position = text.indexOf(range);
                ok(position > previousPosition, period);
                previousPosition = position;

                return { from: new Date(`${from}T00:00:00`), to: new Date(`${to}T23:59:59.999`) };
            })
        );
        const [from, to] = periods[0].split('..');
        deepStrictEqual(source.insightScope, kind ? { kind, today: '2026-06-15', from, to } : undefined);
        if (kind) {
            deepStrictEqual(source.spendingScope, undefined);
        }
        if (!isDefined(kind) || kind === FinanceInsightKindEnum.NOTABLE) {
            deepStrictEqual(source.visual, null);
        }
    };

    return { copy, compactDates, date, money, total, signed, rangeLabel, row, verifyTable, verifySource };
};

const scoreComparison = (
    item: Extract<ReplayCase, { intent: 'compare' | 'change' | 'notable' }>,
    text: string,
    scorer: ReturnType<typeof createScorer>
) => {
    const { language } = item;
    const { copy, date, money, total, signed, rangeLabel, row, verifyTable, verifySource } = scorer;
    const ordinary = item.intent === 'compare';
    const kind = item.intent === 'notable' ? FinanceInsightKindEnum.NOTABLE : FinanceInsightKindEnum.CHANGE;
    const periods = [item.current, item.previous].map(month => interval(month, item.current === 6));
    verifySource(FinanceChatToolEnum.COMPARE_PERIODS, periods, [], ordinary ? undefined : kind);
    const difference = item.spent - item.prior;
    const amounts = ordinary
        ? [signed(difference), money(item.spent), money(item.prior)]
        : [money(difference), money(difference), total(3200 - item.spent), total(3200 - item.prior)];

    if (ordinary) {
        const percent = Math.round((difference / item.prior) * 100);
        deepStrictEqual(text.match(/[+-]?\d+%/gu), [`${percent > 0 ? '+' : ''}${percent}%`]);
    } else {
        const direction = difference > 0 ? copy.savedLess : copy.savedMore;
        const [headline] = text.split('\n');
        deepStrictEqual(headline.includes(copy.comparison), item.current === 6);
        ok(direction.test(headline.replace(copy.comparison, '')), text);
        ok(text.includes(`\n${copy.net}\n`));
    }

    for (const [name, value] of item.movers) {
        ok(text.replaceAll('−', '-').includes(`${name}${ordinary ? ' ' : ' · '}${signed(value)}`), name);
        amounts.push(signed(value));
    }

    if (item.intent === 'change') {
        const unequal = item.current !== 6 && noon(periods[0].slice(-10)).getDate() !== noon(periods[1].slice(-10)).getDate();

        verifyTable(`${copy.net} · EUR${unequal ? `\n${UNEQUAL_PERIOD_NOTE[language]}` : ''}`, [
            row(rangeLabel(periods[0]), 3200 - item.spent),
            row(rangeLabel(periods[1]), 3200 - item.prior),
            row(copy.netDelta, -difference, true),
            row(copy.incomeDelta, 0, true),
            row(copy.spendingDelta, difference, true)
        ]);
    }

    if (item.intent === 'notable') {
        ok(text.includes(`${date('2026-06-02')} · Rent ·`));
        amounts.push(money(900));
    }

    verifyAmounts(text, amounts);
};

const scoreHistory = (
    item: Extract<ReplayCase, { intent: 'history' }>,
    text: string,
    sources: readonly FinanceChatSourceInterface[],
    scorer: ReturnType<typeof createScorer>
) => {
    const { language } = item;
    const { copy, compactDates, total, verifySource } = scorer;

    verifySource(FinanceChatToolEnum.SPENDING_TREND, ['2026-01-01..2026-06-15'], [], FinanceInsightKindEnum.HISTORY);
    const summary = `${copy.actual} (${copy.history})\n${compactDates.formatRange(noon('2026-01-01'), noon('2026-06-15'))} · EUR${isDefined(item.after) ? `\n${copy.exclusion}` : ''}`;
    ok(text.startsWith(`${summary}\n`));
    const monthFormat = new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric' });
    const points = [1627.02, 1627.02, 1307.02, 924.02, 145.02, 1724.02].map((net, index) => {
        const partial = index === 5;
        const label = monthFormat.format(new Date(2026, index, 1)) + (partial ? ` (${REPLAY_LABELS[language][3]})` : '');
        const formatted = total(net);
        ok(text.includes(`${label} · ${formatted}`));

        return { date: `2026-0${index + 1}-01`, partial, label, amount: convertToMicroUnits(net), formatted };
    });

    verifyAmounts(
        text,
        points.map(point => point.formatted)
    );
    deepStrictEqual(sources[0].visual, { kind: FinanceChatVisualKindEnum.SAVINGS, symbol: '€', summary, points });
};

export const scoreReplay = (
    item: Exclude<ReplayCase, { intent: 'handoff' }>,
    text: string,
    sources: readonly FinanceChatSourceInterface[]
) => {
    const { language } = item;
    const scorer = createScorer(language, text, sources);
    const { copy, date, money, total, rangeLabel, row, verifyTable, verifySource } = scorer;

    switch (item.intent) {
        case 'merchant': {
            verifySource(FinanceChatToolEnum.SPENDING_SUMMARY, [item.period], [item.name]);
            const [{ spendingScope }] = sources;
            ok(isDefined(spendingScope));
            deepStrictEqual(spendingScope.monthStart, item.period.slice(0, 10));
            deepStrictEqual(spendingScope.kind, SpendingKindEnum.EXPENSE);
            deepStrictEqual(spendingScope.filter, item.name);
            ok(text.startsWith(`${item.name}\n`));
            verifyAmounts(text, [money(item.value)]);
            break;
        }
        case 'largest': {
            verifySource(FinanceChatToolEnum.FIND_TRANSACTIONS, [item.period], []);
            ok(text.includes(`${date(item.date)} · ${item.name} ·`));
            verifyAmounts(text, [money(item.value)]);
            break;
        }
        case 'compare':
        case 'change':
        case 'notable': {
            scoreComparison(item, text, scorer);
            break;
        }
        case 'cut': {
            verifySource(FinanceChatToolEnum.SPENDING_SUMMARY, [item.period], [item.name], FinanceInsightKindEnum.CUT);
            deepStrictEqual(copy.outcome.exec(text.split('\n')[0])?.slice(1), [money(item.gain), total(item.actual + item.gain)]);
            ok(text.includes(item.name) && text.includes(copy.condition));
            ok(text.includes(`${copy.spending} · ${money(item.expense)}`));
            ok(text.includes(`${copy.actual} · ${total(item.actual)}`));
            deepStrictEqual(text.replaceAll(/\s+%/gu, '%').match(/\d+%/gu), [`${item.percentage}%`]);
            verifyAmounts(text, [money(item.gain), total(item.actual + item.gain), money(item.expense), total(item.actual)]);
            verifyTable(`${text.split('\n')[1]}\n${rangeLabel(item.period)} · EUR`, [
                row(copy.spending, item.expense),
                row(copy.actual, item.actual),
                row(copy.gain, item.gain, true),
                row(copy.projected, item.actual + item.gain)
            ]);
            break;
        }
        case 'history': {
            scoreHistory(item, text, sources, scorer);
            break;
        }
        case 'identity':
        case 'clarify': {
            const collision = item.intent === 'identity' && item.merchantCollision;
            const clarification = item.intent === 'identity' ? categoryClarification : localizedClarification;

            deepStrictEqual(sources, []);
            ok((collision ? merchantCollision : clarification)[language].test(text), text);
            if (collision) {
                ok(!categoryClarification[language].test(text), text);
            }
            verifyAmounts(text, []);
            break;
        }
        default: {
            break;
        }
    }
};
