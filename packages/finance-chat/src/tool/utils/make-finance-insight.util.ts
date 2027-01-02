import { endOfDay } from 'date-fns/endOfDay';

import { isPositiveNumber } from '@rnw-community/shared';

import { FINANCE_INSIGHT_CLARIFICATION } from '../../engine/constant/finance-insight-clarification.constant';
import { FINANCE_INSIGHT_FACTS } from '../../engine/constant/finance-insight-facts.constant';
import { FinanceChatVisualKindEnum } from '../../engine/enum/finance-chat-visual-kind.enum';
import { FINANCE_TOOL_PERIOD_VERSUS } from '../constant/finance-tool-text.constant';

import { formatFinanceDay } from './format-finance-day.util';
import { formatFinancePeriodLabel } from './format-finance-period-label.util';
import { formatFinanceRange } from './format-finance-range.util';
import { localizeFinanceResult } from './localize-finance-result.util';

import type { FinanceInsightRequestType } from '../../engine/interface/finance-insight-request.type';
import type { FinanceToolResultInterface } from '../../engine/interface/finance-tool-result.interface';
import type { FinanceToolContextInterface } from '../interface/finance-tool-context.interface';
import type { ResolvedFinancePeriodInterface } from '../interface/resolved-finance-period.interface';
import type * as Schema from 'effect/Schema';

export const makeFinanceInsight = (context: FinanceToolContextInterface, request: FinanceInsightRequestType) => {
    const base = { summary: [], rows: [], periods: [], resolvedPeriod: null, resolvedNames: [], note: null, visual: null };
    const { text, labels, formatMoney, formatDay } = localizeFinanceResult(base, context.language);
    const money = (amount: number) => formatMoney(context.formatPlanAmount(amount));
    const signed = (amount: number) => `${isPositiveNumber(amount) ? '+' : ''}${money(amount)}`;
    const title = (name: string) =>
        Array.from(name.replaceAll(/[\p{Cc}\p{Cf}<>\s]+/gu, ' ').trim())
            .slice(0, 60)
            .join('');
    const range = (period: Pick<ResolvedFinancePeriodInterface, 'from' | 'to'>) => formatFinanceRange(context.language, period);
    const row = (label: string, amount: number, change = false) => ({
        title: label,
        amount,
        formatted: change ? signed(amount) : money(amount),
        limit: null
    });
    const table = (tableSummary: string, rows: readonly ReturnType<typeof row>[]) =>
        ({
            kind: FinanceChatVisualKindEnum.AMOUNTS,
            currencyCode: context.currencyCode,
            symbol: context.symbol,
            tableSummary,
            rows
        }) as const;
    const notice = (
        outcome: string,
        insightText: string,
        facts: Readonly<Record<string, Schema.Json>> = {}
    ): FinanceToolResultInterface => ({
        ...base,
        insightText,
        [FINANCE_INSIGHT_FACTS]: { outcome, ...facts }
    });
    const answer = (
        insightText: string,
        periods: readonly [Parameters<typeof range>[0], ...Parameters<typeof range>[0][]],
        facts: Readonly<Record<string, Schema.Json>>
    ) => ({
        [FINANCE_INSIGHT_FACTS]: { outcome: request.kind, ...facts },
        ...base,
        insightText,
        resolvedPeriod: periods.map(({ from, to }) => formatFinancePeriodLabel(from, to)).join(FINANCE_TOOL_PERIOD_VERSUS),
        periods: periods.map(({ from, to }) => ({ from, to })),
        insightScope: {
            kind: request.kind,
            today: request.today,
            from: formatFinanceDay(periods[0].from),
            to: formatFinanceDay(periods[0].to)
        }
    });

    return {
        asOf: endOfDay(context.now),
        sameDay: formatFinanceDay(context.now) === request.today,
        text,
        labels: labels(),
        money,
        signed,
        title,
        range,
        row,
        table,
        formatDay,
        notice,
        answer,
        clarify: notice('CLARIFY', FINANCE_INSIGHT_CLARIFICATION[context.language]),
        incomplete: notice(
            'INCOMPLETE',
            text(
                'Some amounts could not be valued. I can’t calculate savings reliably.',
                'Деякі суми не вдалося оцінити. Неможливо точно обчислити заощадження.',
                'Einige Beträge konnten nicht bewertet werden. Die Ersparnisse lassen sich nicht zuverlässig berechnen.',
                'Certains montants n’ont pas pu être évalués. Impossible de calculer précisément l’épargne.',
                'No se pudieron valorar algunos importes. No puedo calcular el ahorro con precisión.'
            )
        )
    };
};
