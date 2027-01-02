import { SpendingKindEnum } from '@budgie/contracts';
import { endOfMonth } from 'date-fns/endOfMonth';
import { isValid } from 'date-fns/isValid';
import { parseISO } from 'date-fns/parseISO';
import { subMonths } from 'date-fns/subMonths';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { FinanceGroupByEnum } from '../../tool/enum/finance-group-by.enum';
import { formatFinanceDay } from '../../tool/utils/format-finance-day.util';
import { FINANCE_LOOKUP_LOCALES } from '../constant/finance-lookup-locales.constant';
import { FINANCE_PERIOD_CLARIFICATION } from '../constant/finance-period-clarification.constant';
import { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';

import { normalizeFinanceQuestion } from './normalize-finance-question.util';
import { resolveFinanceCategoryLookup } from './resolve-finance-category-lookup.util';
import { resolveFinanceMonths } from './resolve-finance-months.util';

import type { FinancePeriod } from '../constant/finance-period-schema.constant';
import type { FinanceChatAskInterface } from '../interface/finance-chat-ask.interface';
import type { FinanceDirectLookupInterface } from '../interface/finance-direct-lookup.interface';
import type { LanguageEnum } from '@budgie/contracts';

const comparison = (
    question: string,
    locale: (typeof FINANCE_LOOKUP_LOCALES)[number],
    today: string
): FinanceDirectLookupInterface | string | null => {
    const { language, patterns, aliases, monthPattern } = locale;
    const matches = [...question.matchAll(monthPattern)];

    if (matches.length !== 2 || !patterns.compare.test(question.replaceAll(monthPattern, '@'))) {
        return null;
    }

    const ranges = resolveFinanceMonths(matches, aliases, today);

    return isDefined(ranges)
        ? { tool: FinanceChatToolEnum.COMPARE_PERIODS, language, parameters: { ...ranges, kind: SpendingKindEnum.EXPENSE } }
        : patterns.clarify;
};

const isSimpleName = (filter: string) => {
    const words = filter.split(' ');

    return (
        /^[\p{L}\d][\p{L}\p{M}\d '&’.-]*$/u.test(filter) &&
        (words.length === 1 || (words.length <= 3 && words.every(word => /^[\p{Lu}\d]/u.test(word) || word === '&')))
    );
};

const spendingSummary = (
    rest: string,
    { language, patterns }: (typeof FINANCE_LOOKUP_LOCALES)[number],
    period: FinancePeriod
): FinanceDirectLookupInterface | null => {
    const summary = patterns.spending.exec(rest);
    const filter = summary?.at(2);
    const preposition = summary?.at(1) ?? '';

    if (
        !isDefined(summary) ||
        (isDefined(filter) &&
            (!isSimpleName(filter) || patterns.compound.test(filter) || patterns.qualifier.test(`${preposition} ${filter}`)))
    ) {
        return null;
    }

    const groupBy = patterns.merchant.test(preposition) ? FinanceGroupByEnum.MERCHANT : FinanceGroupByEnum.CATEGORY;

    return {
        tool: FinanceChatToolEnum.SPENDING_SUMMARY,
        language,
        parameters: {
            period,
            groupBy,
            kind: SpendingKindEnum.EXPENSE,
            ...(isNotEmptyString(filter) && { filter })
        }
    };
};

const spending = (
    question: string,
    locale: (typeof FINANCE_LOOKUP_LOCALES)[number],
    today: string
): FinanceDirectLookupInterface | string | null => {
    const { language, patterns, periods, range, otherDate, aliases, monthPattern } = locale;
    const [match, extra] = question.matchAll(range);
    const named = [...question.matchAll(monthPattern)];

    if (isDefined(extra) || named.length + Number(isDefined(match)) !== 1 || question.includes('@')) {
        return null;
    }

    const rest = isDefined(match)
        ? question.replace(range, '').trim()
        : question.replace(monthPattern, '@').replace(patterns.named, '').trim();

    if (otherDate.test(rest) || rest.includes('@')) {
        return null;
    }

    const period = isDefined(match) ? periods.get(match[0].trim().toLowerCase()) : resolveFinanceMonths(named, aliases, today)?.period;

    if (!isDefined(period)) {
        return patterns.largest.test(rest) || patterns.spending.test(rest) ? FINANCE_PERIOD_CLARIFICATION[language] : null;
    }

    if (patterns.largest.test(rest)) {
        return { tool: FinanceChatToolEnum.FIND_TRANSACTIONS, language, parameters: { largest: true, period } };
    }

    return spendingSummary(rest, locale, period);
};

const previousMonth = (history: FinanceChatAskInterface['history'], language: LanguageEnum): FinanceDirectLookupInterface | string => {
    const previous = history.at(-1)?.spendingScope;

    if (!isDefined(previous)) {
        return FINANCE_PERIOD_CLARIFICATION[language];
    }

    const { kind, filter, groupBy, monthStart } = previous;
    const start = parseISO(monthStart);

    if (!isValid(start) || start.getDate() !== 1) {
        return FINANCE_PERIOD_CLARIFICATION[language];
    }

    const month = subMonths(start, 1);

    return {
        tool: FinanceChatToolEnum.SPENDING_SUMMARY,
        language,
        previous,
        parameters: {
            kind,
            groupBy,
            period: { from: formatFinanceDay(month), to: formatFinanceDay(endOfMonth(month)) },
            ...(isNotEmptyString(filter) && { filter })
        }
    };
};

export const resolveFinanceSpendingLookup = (
    input: Pick<FinanceChatAskInterface, 'question' | 'history' | 'today'>
): FinanceDirectLookupInterface | string | null => {
    const question = normalizeFinanceQuestion(input.question);

    for (const locale of FINANCE_LOOKUP_LOCALES) {
        const { language, patterns } = locale;

        if (patterns.previous.test(question)) {
            return previousMonth(input.history, language);
        }

        const lookup =
            resolveFinanceCategoryLookup(question.replace(patterns.show, ''), locale, false) ??
            spending(question, locale, input.today) ??
            comparison(question, locale, input.today);

        if (isDefined(lookup)) {
            return lookup;
        }
    }

    return null;
};
