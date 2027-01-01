import { LanguageEnum, SpendingKindEnum } from '@budgie/contracts';
import { endOfMonth } from 'date-fns/endOfMonth';
import { isValid } from 'date-fns/isValid';
import { parseISO } from 'date-fns/parseISO';
import { subMonths } from 'date-fns/subMonths';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { FinanceGroupByEnum } from '../../tool/enum/finance-group-by.enum';
import { formatFinanceDay } from '../../tool/utils/format-finance-day.util';
import { FINANCE_PERIOD_CLARIFICATION } from '../constant/finance-period-clarification.constant';
import { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import { FinancePeriodEnum } from '../enum/finance-period.enum';

import type { FinancePeriod } from '../constant/finance-period-schema.constant';
import type { FinanceChatAskInterface } from '../interface/finance-chat-ask.interface';
import type { FinanceDirectLookupInterface } from '../interface/finance-direct-lookup.interface';

const PATTERNS = {
    [LanguageEnum.EN]: {
        current: 'this month',
        last: 'last month|the previous month',
        year: 'this year',
        spending: /^(?:how much|what) (?:did i spend|have i spent)(?: (on|at) (.+))?$/iu,
        merchant: /^at$/iu,
        qualifier: /^on (?:everything|all)$/iu,
        largest: /^(?:(?:what|which) (?:is|was) )?(?:my )?(?:biggest|largest|most expensive) (?:single )?(?:purchase|expense)$/iu,
        previous: /^(?:and |what about )?(?:the )?(?:month before|previous month)$/iu,
        compare:
            /^(?:(?:why )?(?:did i spend|have i spent) (?:more|less) in @ than (?:in )?@|compare (?:my )?spending (?:in )?@ (?:with|to|and|vs) (?:in )?@)$/iu,
        months: 'january february march april may june july august september october november december',
        compound:
            /^(?:it|this|that|these|those|them|him|her|me|us|myself|ourselves|there|here)$|(?:^| )(?:and|or|except|excluding|versus|vs|compared|than|by|not|with|without|including|plus|minus|average|per|each|every|daily|weekly|monthly|yearly|a|an|the|my|our|in|so far|using|on|at|for|most)(?: |$)/iu,
        clarify: 'Which two months should I compare? Include the year for each.'
    },
    [LanguageEnum.UK]: {
        current: 'цього місяця|за цей місяць',
        last: 'минулого місяця|за минулий місяць',
        year: 'цього року|за цей рік',
        spending: /^скільки (?:я )?(?:витратив|витратила|витрачено)(?: (на|у|в) (.+))?$/iu,
        merchant: /^(?:у|в)$/iu,
        qualifier: /^(?:[ву] (?:цілому|готівці)|на (?:все|усе))$/iu,
        largest: /^(?:яка (?:була )?)?(?:моя )?(?:найбільша|найдорожча) (?:покупка|витрата)$/iu,
        previous: /^(?:а |і )?(?:місяцем раніше|місяць до того|за попередній місяць|попереднього місяця)$/iu,
        compare:
            /^(?:чому (?:я )?витрати(?:в|ла) (?:у |в )?@ більше,? ніж (?:у |в )?@|чому (?:я )?витрати(?:в|ла) більше (?:у |в )?@,? ніж (?:у |в )?@|порівняй (?:мої )?витрати (?:за |у |в )?@ (?:і|та|з) (?:за |у |в )?@)$/iu,
        months: 'січень|січні|січня лютий|лютому|лютого березень|березні|березня квітень|квітні|квітня травень|травні|травня червень|червні|червня липень|липні|липня серпень|серпні|серпня вересень|вересні|вересня жовтень|жовтні|жовтня листопад|листопаді|листопада грудень|грудні|грудня',
        compound:
            /^(?:це|цей|цю|ці|цьому|цього|них|нього|неї|ній|мене|нас|себе|там|тут)$|(?:^| )(?:і|й|та|або|крім|без|ніж|порівняно|не|з|із|зі|включно|включаючи|плюс|мінус|середньому|щодня|щотижня|щомісяця|кожного|кожен|кожну|карткою|готівкою|за|на|станом|мо[їює]|мій|сво[їює]|свій|загалом|усього|всього)(?: |$)/iu,
        clarify: 'Які два місяці порівняти? Вкажіть рік для кожного.'
    },
    [LanguageEnum.DE]: {
        current: 'diesen monat|in diesem monat',
        last: 'letzten monat|im letzten monat',
        year: 'dieses jahr|in diesem jahr',
        spending: /^wie viel habe ich(?: (für|bei) (.+))? ausgegeben$/iu,
        merchant: /^bei$/iu,
        qualifier: /^für alles$/iu,
        largest: /^(?:was (?:ist|war) )?(?:mein )?(?:größter|teuerster) (?:einkauf|kauf)$/iu,
        previous: /^(?:und )?(?:im |der |den )?(?:monat davor|vormonat|vorigen monat)$/iu,
        compare:
            /^(?:warum habe ich im @ (?:mehr|weniger) (?:ausgegeben als im @|als im @ ausgegeben)|vergleiche (?:meine )?ausgaben im @ (?:mit|und) (?:im )?@)$/iu,
        months: 'januar februar märz april mai juni juli august september oktober november dezember',
        compound:
            /^(?:es|dies(?:e[nrms]?)?|sie|ihn|ihm|ihnen|mich|uns|dort|hier)$|(?:^| )(?:und|oder|außer|ohne|als|statt|nicht|mit|inklusive|einschließlich|plus|minus|durchschnitt|durchschnittlich|pro|je|jede[nsm]?|im|täglich|wöchentlich|monatlich|bisher|für|bei|de[rnms]|die|das|mein(?:e[nrms]?)?|insgesamt|bar)(?: |$)/iu,
        clarify: 'Welche zwei Monate soll ich vergleichen? Bitte gib jeweils das Jahr an.'
    },
    [LanguageEnum.FR]: {
        current: 'ce mois-ci|ce mois',
        last: 'le mois dernier|le mois passé',
        year: 'cette année',
        spending: /^combien (?:ai-je|j['’]ai) dépensé(?: (en|pour|chez|à) (.+))?$/iu,
        merchant: /^(?:chez|à)$/iu,
        qualifier: /^(?:en (?:tout|total|espèces|liquide|ligne)|pour tout)$/iu,
        largest: /^(?:quel (?:a été|est|était) )?(?:mon )?(?:plus gros achat|achat le plus (?:cher|élevé|important))$/iu,
        previous: /^(?:et )?(?:le )?mois (?:précédent|d['’]avant)$/iu,
        compare:
            /^(?:pourquoi (?:ai-je|j['’]ai) dépensé (?:plus|moins) en @ qu['’]en @|compare (?:mes |les )?dépenses (?:en |de )?@ (?:et|avec) (?:en |de |d['’])?@)$/iu,
        months: 'janvier février mars avril mai juin juillet août septembre octobre novembre décembre',
        compound:
            /^(?:ça|cela|ceci|eux|elles?|lui|moi|nous|ici|là)$|^l['’]|(?:^| )(?:et|ou|hors|sans|sauf|contre|pas|avec|y compris|dont|plus|moins|moyenne|par|chaque|quotidiennement|mensuellement|pour|chez|à|le|la|les|des|du|mon|ma|mes|en|au)(?: |$)/iu,
        clarify: 'Quels mois souhaitez-vous comparer ? Précisez l’année pour chacun.'
    },
    [LanguageEnum.ES]: {
        current: 'este mes',
        last: 'el mes pasado|el mes anterior',
        year: 'este año',
        spending: /^cuánto (?:gasté|he gastado)(?: (en la tienda|en|para) (.+))?$/iu,
        merchant: /^en la tienda$/iu,
        qualifier: /^(?:en (?:total|efectivo|todo|línea)|para todo)$/iu,
        largest: /^(?:cuál (?:fue|es|ha sido) )?(?:mi )?(?:mayor compra|compra más (?:grande|cara))$/iu,
        previous: /^(?:y )?(?:el )?mes (?:anterior|de antes)$/iu,
        compare:
            /^(?:por qué (?:gasté|he gastado) (?:más|menos) en @ que en @|compara (?:mis |los )?gastos (?:en |de )?@ (?:y|con) (?:en |de )?@)$/iu,
        months: 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre',
        compound:
            /^(?:est?[aeo]s?|ell[ao]s?|él|mí|nosotr[oa]s|ahí|allí|aquí)$|(?:^| )(?:y|o|sin|excepto|que|frente|no|con|incluyendo|incluido|más|menos|promedio|media|por|cada|al|diariamente|mensualmente|para|hasta|el|los|las?|mis?|en)(?: |$)/iu,
        clarify: '¿Qué dos meses quieres comparar? Indica el año de cada uno.'
    }
} satisfies Record<LanguageEnum, Record<string, string | RegExp>>;

const LOCALES = Object.values(LanguageEnum).map(language => {
    const patterns = PATTERNS[language];
    const aliases = patterns.months.split(' ');
    const names = aliases.join('|');
    const periods = new Map([
        ...patterns.current.split('|').map(value => [value, FinancePeriodEnum.THIS_MONTH] as const),
        ...patterns.last.split('|').map(value => [value, FinancePeriodEnum.LAST_MONTH] as const),
        ...patterns.year.split('|').map(value => [value, FinancePeriodEnum.THIS_YEAR] as const)
    ]);

    return {
        language,
        patterns,
        aliases,
        periods,
        range: new RegExp(`(?:^| )(?:${[...periods.keys()].join('|')})(?= |$)`, 'giu'),
        monthPattern: new RegExp(String.raw`(?<!\p{L})(${names})(?: (\d{4}))?(?![\p{L}\d])`, 'giu'),
        otherDate: new RegExp(String.raw`(?<!\p{L})(?:\d{4}|${names})(?!\p{L})`, 'iu')
    };
});

const monthRange = (start: Date) => ({ from: formatFinanceDay(start), to: formatFinanceDay(endOfMonth(start)) });

const comparisonRanges = (matches: readonly RegExpMatchArray[], aliases: readonly string[], today: string) => {
    const now = parseISO(today);
    const sharedYear = matches[0].at(2) ?? matches[1].at(2);
    const months = matches.map(match => aliases.findIndex(names => names.split('|').includes(match[1].toLowerCase())));
    const oneYear = isDefined(matches[0].at(2)) !== isDefined(matches[1].at(2));
    const ambiguousYear = oneYear && Math.abs(months[0] - months[1]) === aliases.length - 1;

    if (!isValid(now) || ambiguousYear || matches.some(match => isDefined(match[2]) && match[2].startsWith('0'))) {
        return null;
    }

    const [period, previousPeriod] = months.map((month, index) => {
        const year = isDefined(sharedYear)
            ? Number(matches[index].at(2) ?? sharedYear)
            : now.getFullYear() - Number(month > now.getMonth());

        return monthRange(new Date(year, month, 1));
    });

    if (period.from === previousPeriod.from || period.from > today || previousPeriod.from > today) {
        return null;
    }

    return { period, previousPeriod };
};

const comparison = (question: string, locale: (typeof LOCALES)[number], today: string): FinanceDirectLookupInterface | string | null => {
    const { language, patterns, aliases, monthPattern } = locale;
    const matches = [...question.matchAll(monthPattern)];

    if (matches.length !== 2 || !patterns.compare.test(question.replaceAll(monthPattern, '@'))) {
        return null;
    }

    const ranges = comparisonRanges(matches, aliases, today);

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
    { language, patterns }: (typeof LOCALES)[number],
    period: Extract<FinancePeriod, string>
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

const spending = (question: string, locale: (typeof LOCALES)[number]): FinanceDirectLookupInterface | null => {
    const { language, patterns, periods, range, otherDate } = locale;
    const [match, extra] = question.matchAll(range);
    const period = isDefined(match) ? periods.get(match[0].trim().toLowerCase()) : null;

    if (!isDefined(period) || isDefined(extra)) {
        return null;
    }

    const rest = question.replace(range, '').trim();

    if (otherDate.test(rest)) {
        return null;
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

    return {
        tool: FinanceChatToolEnum.SPENDING_SUMMARY,
        language,
        previous,
        parameters: { kind, groupBy, period: monthRange(subMonths(start, 1)), ...(isNotEmptyString(filter) && { filter }) }
    };
};

export const resolveFinanceSpendingLookup = (
    input: Pick<FinanceChatAskInterface, 'question' | 'history' | 'today'>
): FinanceDirectLookupInterface | string | null => {
    const question = input.question
        .trim()
        .replace(/^¿/u, '')
        .replace(/[?.!]+$/u, '')
        .trimEnd()
        .replaceAll(/\s+/gu, ' ');

    for (const locale of LOCALES) {
        const { language, patterns } = locale;

        if (patterns.previous.test(question)) {
            return previousMonth(input.history, language);
        }

        const lookup = spending(question, locale) ?? comparison(question, locale, input.today);

        if (isDefined(lookup)) {
            return lookup;
        }
    }

    return null;
};
