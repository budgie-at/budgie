import { LanguageEnum, SpendingKindEnum, convertToMicroUnits } from '@budgie/contracts';
import { FinanceChatToolEnum, FinanceChatVisualKindEnum, FinanceInsightKindEnum } from '@budgie/finance-chat';
import { deepStrictEqual, ok } from 'node:assert/strict';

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

const months = ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31', '2026-06-15'];
const interval = (month: number, partial: boolean) => {
    const end = months[month - 1];
    const start = end.slice(0, -2);

    return `${start}01..${partial ? `${start}15` : end}`;
};

export const verifyAmounts = (text: string, amounts: readonly string[]) => {
    deepStrictEqual(text.match(/\p{Sc}/gu) ?? [], amounts.map(amount => amount.match(/\p{Sc}/u)?.[0]));
    deepStrictEqual(text.replaceAll('−', '-').match(/[+-]?\p{Sc}\d+(?:[,.\u00a0\u202f]\d{3})*[,.]\d{2}(?!\d)/gu) ?? [], amounts);
};

export const scoreReplay = (item: Exclude<ReplayCase, { intent: 'handoff' }>, text: string, sources: readonly FinanceChatSourceInterface[]) => {
    const { language } = item;
    const digits = new Intl.NumberFormat(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const dates = new Intl.DateTimeFormat(language, { year: 'numeric', month: 'long', day: 'numeric' });
    const compactDates = new Intl.DateTimeFormat(language, { year: 'numeric', month: 'short', day: 'numeric' });
    const noon = (day: string) => new Date(`${day}T12:00:00`);
    const date = (day: string) => dates.format(noon(day));
    const money = (amount: number) => `€${digits.format(Math.abs(amount))}`;
    const signed = (amount: number) => `${amount < 0 ? '-' : amount > 0 ? '+' : ''}${money(amount)}`;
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
        deepStrictEqual(source.periods, periods.map(period => {
            const [from, to] = period.split('..');
            const range = isDefined(kind) ? compactDates.formatRange(noon(from), noon(to)) : `${date(from)} – ${date(to)}`;
            const position = text.indexOf(range);
            ok(position > previousPosition, period);
            previousPosition = position;

            return { from: new Date(`${from}T00:00:00`), to: new Date(`${to}T23:59:59.999`) };
        }));
        const [from, to] = periods[0].split('..');
        deepStrictEqual(source.insightScope, kind ? { kind, today: '2026-06-15', from, to } : undefined);
        if (kind) {
            deepStrictEqual(source.spendingScope, undefined);
        }
        if (kind !== FinanceInsightKindEnum.HISTORY) {
            deepStrictEqual(source.visual, null);
        }
    };

    switch (item.intent) {
        case 'merchant':
            verifySource(FinanceChatToolEnum.SPENDING_SUMMARY, [item.period], [item.name]);
            deepStrictEqual(sources[0].spendingScope?.monthStart, item.period.slice(0, 10));
            deepStrictEqual(sources[0].spendingScope?.kind, SpendingKindEnum.EXPENSE);
            deepStrictEqual(sources[0].spendingScope?.filter, item.name);
            ok(text.startsWith(`${item.name}\n`));
            verifyAmounts(text, [money(item.value)]);
            break;
        case 'largest':
            verifySource(FinanceChatToolEnum.FIND_TRANSACTIONS, [item.period], []);
            ok(text.includes(`${date(item.date)} · ${item.name} ·`));
            verifyAmounts(text, [money(item.value)]);
            break;
        case 'compare':
        case 'change':
        case 'notable': {
            const ordinary = item.intent === 'compare';
            const kind = item.intent === 'notable' ? FinanceInsightKindEnum.NOTABLE : FinanceInsightKindEnum.CHANGE;
            const periods = [item.current, item.previous].map(month => interval(month, item.current === 6));
            verifySource(FinanceChatToolEnum.COMPARE_PERIODS, periods, [], ordinary ? undefined : kind);
            const difference = item.spent - item.prior;
            const amounts = ordinary
                ? [signed(difference), money(item.spent), money(item.prior)]
                : [signed(-difference), signed(3200 - item.spent), signed(3200 - item.prior), money(0), signed(difference)];

            if (ordinary) {
                const percent = Math.round(difference / item.prior * 100);
                deepStrictEqual(text.match(/[+-]?\d+%/gu), [`${percent > 0 ? '+' : ''}${percent}%`]);
            }
            for (const [name, value] of item.movers) {
                ok(text.replaceAll('−', '-').includes(`${name}${ordinary ? ' ' : ' · '}${signed(value)}`), name);
                amounts.push(signed(value));
            }
            if (item.intent === 'notable') {
                ok(text.includes(`${date('2026-06-02')} · Rent ·`));
                amounts.push(money(900));
            }
            verifyAmounts(text, amounts);
            break;
        }
        case 'cut':
            verifySource(FinanceChatToolEnum.SPENDING_SUMMARY, [item.period], [item.name], FinanceInsightKindEnum.CUT);
            ok(text.includes(item.name));
            deepStrictEqual(text.replaceAll(/\s+%/gu, '%').match(/\d+%/gu), [`${item.percentage}%`]);
            verifyAmounts(text, [money(item.expense), signed(item.actual), signed(item.gain), signed(item.actual + item.gain)]);
            break;
        case 'history': {
            verifySource(FinanceChatToolEnum.SPENDING_TREND, ['2026-01-01..2026-06-15'], [], FinanceInsightKindEnum.HISTORY);
            const monthFormat = new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric' });
            const points = [1627.02, 1627.02, 1307.02, 924.02, 145.02, 1724.02].map((net, index) => {
                const partial = index === 5;
                const label = monthFormat.format(new Date(2026, index, 1)) + (partial ? ` (${REPLAY_LABELS[language][3]})` : '');
                const formatted = signed(net);
                ok(text.includes(`${label} · ${formatted}`));

                return { date: `2026-0${index + 1}-01`, partial, label, amount: convertToMicroUnits(net), formatted };
            });

            verifyAmounts(text, points.map(point => point.formatted));
            deepStrictEqual(sources[0].visual, { kind: FinanceChatVisualKindEnum.SAVINGS, symbol: '€', points });
            break;
        }
        case 'identity':
        case 'clarify':
            deepStrictEqual(sources, []);
            ok((item.intent === 'identity' ? categoryClarification : localizedClarification)[language].test(text), text);
            verifyAmounts(text, []);
            break;
    }
};
