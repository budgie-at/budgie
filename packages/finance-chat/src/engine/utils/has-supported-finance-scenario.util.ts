import { CurrencyEnum, LanguageEnum } from '@budgie/contracts';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import { isPlainRecord } from '../type-guard/is-plain-record.type-guard';

import { parseFinanceNumber } from './parse-finance-number.util';

import type { FinanceChatAskInterface } from '../interface/finance-chat-ask.interface';

const TERMS = {
    [LanguageEnum.EN]: {
        months: 'months?',
        monthly: 'a month|per month|each month|every month|monthly|/month',
        interval: 'every|each',
        money: 'afford|costs?|price|save|saving|target',
        currencyWords: { USD: ['dollar', 'dollars', 'buck', 'bucks'], GBP: ['pound', 'pounds'], JPY: ['yen'] },
        foreignQualifier: 'canadian|australian|new zealand|hong kong|singapore|taiwanese|egyptian|lebanese|syrian|sudanese|cfa',
        scale: 'thousands?|millions?|billions?|trillions?|grand',
        deadline: 'by|before|until|next month',
        arrival:
            "how many months|what month|(?:until|before) (?:i|we)(?:['’]ve saved| (?:have|reach|save|can save))|by (?:saving|putting away)",
        period: 'years?|weeks?|days?|quarters?|yr|wk',
        term: 'for|over',
        rate: 'per',
        recurring: 'daily|(?:bi-?)?weekly|fortnightly|yearly|annual(?:ly)?|per annum|quarterly'
    },
    [LanguageEnum.DE]: {
        months: 'monat(?:e|en)?',
        monthly: 'im monat|pro monat|jeden monat|monatlich(?:e[mnrs]?)?|/monat',
        interval: 'alle|jede[nms]?',
        money: 'leisten|kostet|preis|sparen|sparziel',
        currencyWords: { USD: ['dollar', 'dollars'], CHF: ['franken'], GBP: ['pfund'] },
        foreignQualifier: 'kanadisch|australisch|neuseeländisch|hongkong|singapur|ägyptisch|libanesisch|syrisch|sudanesisch',
        scale: 'tsd|mio|mrd|tausend|million(?:en)?|milliarden?',
        deadline: 'bis',
        arrival: 'wie viele monate|wie vielen monaten|bis (?:ich|wir)(?= (?:\\p{Sc}|\\d))',
        period: 'jahr(?:e|en)?|wochen?|tag(?:e|en)?|quartal(?:e|en|s)?',
        term: 'für|über',
        rate: 'pro|je|im|am|in der',
        recurring: '(?:(?:viertel)?jährlich|wöchentlich|täglich)(?:e[mnrs]?)?|quartalsweise'
    },
    [LanguageEnum.UK]: {
        months: 'місяц(?:ь|і|ів)',
        monthly: 'на місяць|щомісяця|щомісячн\\p{L}+|кожного місяця|/місяць|/міс',
        interval: 'кожні|кожних|кожен|кожного|кожний|раз на',
        money: 'дозволити|коштує|ціна|заощадити|накопичити',
        currencyWords: {
            USD: ['долар', 'долари', 'доларів'],
            UAH: ['гривня', 'гривні', 'гривень', 'гривню'],
            GBP: ['фунт', 'фунти', 'фунтів'],
            JPY: ['єна', 'єни', 'єн']
        },
        foreignQualifier: 'канад|австралі|новозеланд|нової зеландії|гонконг|сінгапур|тайван|єгип|ліван|сирій|сирії|судан',
        scale: 'к|тис|тисяч[аі]?|млн|млрд|мільйон(?:и|ів)?|мільярд(?:и|ів)?',
        deadline: 'до',
        arrival: 'скільки місяців',
        period: 'рік|роки|років|року|тиждень|тижні|тижнів|тижня|день|дні|днів|дня|квартал(?:и|ів|у)?',
        term: 'на|протягом|упродовж|впродовж',
        rate: 'на|за',
        recurring: 'щодня|щотижня|щороку|щорічно|щокварталу|(?:щоденн|щотижнев|щорічн|(?:що)?квартальн)\\p{L}+'
    },
    [LanguageEnum.FR]: {
        months: 'mois',
        monthly: 'par mois|chaque mois|mensuel(?:les?|s|lement)?|/mois',
        interval: 'tous les|toutes les|chaque',
        money: 'payer|permettre|prix|épargner|économiser',
        currencyWords: { USD: ['dollar', 'dollars'], JPY: ['yen', 'yens'] },
        foreignQualifier: 'canadien|australien|néo-zélandais|de hong kong|de singapour|taïwanais|égyptien|libanais|syrien|soudanais',
        scale: 'mds?|mille|millions?|milliards?',
        deadline: "avant|d’ici|d'ici|jusqu’à|jusqu'à|jusqu’en|jusqu'en",
        arrival: 'combien de mois',
        period: 'un an|ans|années?|semaines?|jours?|trimestres?',
        term: 'pour|sur|pendant',
        rate: 'par',
        recurring:
            'par an|chaque an|/an|hebdomadaires?|(?:annuel|trimestriel)(?:les?|s|lement)?|quotidien(?:nes?|s|nement)?|un mois sur deux'
    },
    [LanguageEnum.ES]: {
        months: 'mes(?:es)?',
        monthly: 'al mes|por mes|cada mes|mensual(?:es|mente)?|/mes',
        interval: 'cada',
        money: 'permitir|permitirme|cuesta|precio|ahorrar',
        currencyWords: { USD: ['dólar', 'dólares', 'dolar', 'dolares'], GBP: ['libra', 'libras'], JPY: ['yen', 'yenes'] },
        foreignQualifier: 'canadiense|australian|neozeland|de hong kong|de singapur|taiwanés|egipci|libanés|siri|sudanes',
        scale: 'mil|millón|millones|billón|billones',
        deadline:
            'hasta|antes de|para(?= (?:el |la )?(?:\\d|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|fin(?:al)? de|finales de|mañana|hoy|lunes|martes|miércoles|jueves|viernes|sábado|domingo))',
        arrival: 'cuántos meses',
        period: 'años?|semanas?|días?|trimestres?',
        term: 'a|para|por|durante|a lo largo de',
        rate: 'al|a la|por',
        recurring: 'diari[oa]s?|diariamente|(?:semanal|anual|trimestral)(?:es|mente)?|mes por medio|un mes sí y otro no'
    }
} satisfies Record<LanguageEnum, Record<string, string | Partial<Record<CurrencyEnum, readonly string[]>>>>;

const alternatives = (key: Exclude<keyof (typeof TERMS)[LanguageEnum.EN], 'currencyWords'>) =>
    Object.values(TERMS)
        .map(words => words[key])
        .join('|');
const MONTHS = new RegExp(`^(?:${alternatives('months')})(?!\\p{L})`, 'iu');
const MONTHLY = new RegExp(`^(?:${alternatives('monthly')})(?!\\p{L})`, 'iu');
const MONTHLY_BEFORE = new RegExp(`(?:^|[^\\p{L}])(?:${alternatives('monthly')})$`, 'iu');
const MONEY_CONTEXT = new RegExp(`(?:^|[^\\p{L}])(?:${alternatives('money')})$`, 'iu');
const SCALE = new RegExp(`^(?:\\p{Pd}\\s*)?(?:k|m|b|bn|mn|mm|mln|mill|${alternatives('scale')})(?!\\p{L})`, 'iu');
const RECURRING_PERIODS = Object.values(TERMS)
    .map(
        ({ interval, rate, period, months, recurring }) =>
            String.raw`${recurring}|(?:/|(?:${rate}|${interval})\s+)(?:${period})|(?:${interval})\s+[\p{L}\d]+\.?\s+(?:${months}|${period})`
    )
    .join('|');
const RECURRING = new RegExp(String.raw`(?<!\p{L})(?:${RECURRING_PERIODS})(?!\p{L})`, 'iu');
const PAYMENT_TERM = new RegExp(String.raw`(?<!\p{L})(?:${alternatives('term')})\s+\d+\s+(?:${alternatives('months')})(?!\p{L})`, 'iu');
const RATE_AFTER_AMOUNT = new RegExp(String.raw`\d\D*?(?<!\p{L})a\s+(?:${TERMS[LanguageEnum.EN].period})(?!\p{L})`, 'iu');
const UNSUPPORTED_DEADLINE = new RegExp(String.raw`(?<!\p{L})(?:${alternatives('period')})(?!\p{L})`, 'iu');
const MONTHLY_PHRASE = new RegExp(`(?<!\\p{L})(?:${alternatives('monthly')})(?!\\p{L})`, 'giu');
const ARRIVAL_PHRASE = new RegExp(`(?<!\\p{L})(?:${alternatives('arrival')})(?!\\p{L})`, 'giu');
const DEADLINE = new RegExp(`(?:^|[^\\p{L}])(?:${alternatives('deadline')}|${alternatives('months')})(?!\\p{L})`, 'iu');
const SHORT_UNITS = new Map<string, string>([
    ['€', CurrencyEnum.EUR],
    ['$', CurrencyEnum.USD],
    ['US$', CurrencyEnum.USD],
    ['CA$', CurrencyEnum.CAD],
    ['£', CurrencyEnum.GBP],
    ['₴', CurrencyEnum.UAH],
    ['ГРН', CurrencyEnum.UAH],
    ['¥', CurrencyEnum.JPY]
]);
const CURRENCY_WORDS = new Map(
    Object.values(TERMS).flatMap(({ currencyWords }) =>
        Object.entries<readonly string[]>(currencyWords).flatMap(([code, names]) => names.map(name => [name.toUpperCase(), code] as const))
    )
);
const FOREIGN_QUALIFIER = new RegExp(`^(?:${alternatives('foreignQualifier')})`, 'iu');
const AMBIGUOUS_CODES = new Set([CurrencyEnum.PEN, CurrencyEnum.CUP, CurrencyEnum.ALL, CurrencyEnum.GEL].map(code => code.toLowerCase()));
const CURRENCY_CODES = Object.values(CurrencyEnum).join('|');
const QUALIFYING_CODE = new RegExp(`^\\(?(${CURRENCY_CODES})(?!\\p{L})`, 'u');
const PRODUCT_PREFIX = /(?:^|[^\p{L}\d])\p{Lu}{2,}$/u;

const localizedUnits = (currency: string, language: LanguageEnum, currencyDisplay: 'symbol' | 'name') => {
    const formatter = new Intl.NumberFormat(language, { style: 'currency', currency, currencyDisplay, maximumFractionDigits: 0 });
    const samples = currencyDisplay === 'name' ? [1, 2, 5] : [1];

    return samples.map(count =>
        formatter
            .format(count)
            .replaceAll(/[\p{Nd}\p{Cf}]/gu, '')
            .trim()
            .toUpperCase()
    );
};

const currencyUnits = (currency: string, symbol: string | undefined) => {
    const units = new Map([...SHORT_UNITS, ...CURRENCY_WORDS]);

    for (const language of Object.values(LanguageEnum)) {
        for (const unit of [...localizedUnits(currency, language, 'symbol'), ...localizedUnits(currency, language, 'name')]) {
            if (isNotEmptyString(unit) && !units.has(unit)) {
                units.set(unit, currency);
            }
        }
    }

    const baseSymbol = symbol?.trim().toUpperCase();

    if (isNotEmptyString(baseSymbol) && !Object.hasOwn(CurrencyEnum, baseSymbol)) {
        units.set(baseSymbol, currency);
    }

    return units;
};

const numberPattern = (units: ReadonlyMap<string, string>) => {
    const aliases = [...units.keys()]
        .sort((first, second) => second.length - first.length)
        .map(unit => {
            const escaped = unit.replaceAll(/[.*+?^${}()|[\]\\]/gu, '\\$&');

            return /\p{L}$/u.test(unit) ? `${escaped}(?!\\p{L})` : escaped;
        })
        .join('|');
    const currency = String.raw`(?:[a-z]{0,3}\p{Sc}|${aliases}|(?:${CURRENCY_CODES})(?!\p{L}))`;

    return new RegExp(String.raw`(?:(?<!\p{L})(${currency})\s*)?(\d+(?:(?:[.,'’]|\p{Zs}(?=\d{3}(?!\d)))\d+)*)(?:\s*(${currency}))?`, 'giu');
};

const hasTwoUnits = (prefix: string | undefined, suffix: string | undefined) =>
    isDefined(prefix) && isDefined(suffix) && !AMBIGUOUS_CODES.has(suffix);

const acceptsBareValue = (key: string, before: string, after: string) =>
    key === 'months' || (MONEY_CONTEXT.test(before.trimEnd()) && (MONTHLY.test(after) || /^[?.!]*$/u.test(after)));

const hasAmountSign = (before: string) =>
    /\p{L}\s+-\s+$/u.test(before) ? MONEY_CONTEXT.test(before.slice(0, before.lastIndexOf('-')).trimEnd()) : /[−+-]\s*$/u.test(before);

const scenarioValues = (
    question: string,
    ask: Pick<FinanceChatAskInterface, 'baseCurrency' | 'baseCurrencySymbol'>,
    tool: FinanceChatToolEnum
) => {
    const baseCurrency = ask.baseCurrency.toUpperCase();
    const values = new Map<string, number>();

    if (!/\d/u.test(question)) {
        return values;
    }

    if (!/^[A-Z]{3}$/u.test(baseCurrency) || RECURRING.test(question)) {
        return null;
    }

    const units = currencyUnits(baseCurrency, ask.baseCurrencySymbol);
    const acceptsUnit = (unit: string, suffix: string | undefined, after: string) => {
        const qualifier = QUALIFYING_CODE.exec(after)?.at(1);

        return (
            (units.get(unit) ?? unit) === baseCurrency &&
            (!isDefined(qualifier) || qualifier === baseCurrency) &&
            (!CURRENCY_WORDS.has(unit) || (isDefined(suffix) && !FOREIGN_QUALIFIER.test(after)))
        );
    };
    const numbers = [...question.matchAll(numberPattern(units))].filter(
        match => isDefined(match[1]) || isDefined(match[3]) || !PRODUCT_PREFIX.test(question.slice(0, match.index))
    );

    const hasMonthlyPhrase = question.search(MONTHLY_PHRASE) !== -1;

    const amountKey = (before: string, after: string) =>
        hasMonthlyPhrase && (numbers.length === 1 || MONTHLY.test(after) || MONTHLY_BEFORE.test(before.trimEnd())) ? 'monthly' : 'amount';

    for (const match of numbers) {
        const prefix = match.at(1);
        const suffix = match.at(3);
        const before = question.slice(0, match.index);
        const after = question.slice(match.index + match[0].length).trimStart();
        const unit = (prefix ?? suffix)?.toUpperCase();
        const amount = parseFinanceNumber(match[2]);

        if (!isDefined(amount) || hasTwoUnits(prefix, suffix) || hasAmountSign(before) || /[.,]$/u.test(before) || SCALE.test(after)) {
            return null;
        }

        const months = !isDefined(unit) && MONTHS.test(after);
        const key = months ? 'months' : amountKey(before, after);

        if (values.has(key) || after.startsWith('%')) {
            return null;
        }

        if (isDefined(unit) && !acceptsUnit(unit, suffix, after)) {
            return null;
        }

        if (!isDefined(unit) && !acceptsBareValue(key, before, after)) {
            return null;
        }

        values.set(key, amount);
    }

    if (hasMonthlyPhrase && !values.has('monthly')) {
        return tool === FinanceChatToolEnum.SAVINGS_PLAN && values.has('months') ? values : null;
    }

    return values;
};

export const hasSupportedFinanceScenario = (
    tool: FinanceChatToolEnum,
    input: unknown,
    ask: Pick<FinanceChatAskInterface, 'question' | 'baseCurrency' | 'baseCurrencySymbol'>
): boolean => {
    if ((tool !== FinanceChatToolEnum.MONEY_CHECK && tool !== FinanceChatToolEnum.SAVINGS_PLAN) || !isPlainRecord(input)) {
        return true;
    }

    const question = ask.question.replaceAll(/\/\s*/gu, ' /');
    const values = scenarioValues(question, ask, tool);

    if (!isDefined(values)) {
        return false;
    }

    if (tool === FinanceChatToolEnum.MONEY_CHECK) {
        if (PAYMENT_TERM.test(question) || RATE_AFTER_AMOUNT.test(question)) {
            return false;
        }

        if (values.has('monthly')) {
            return values.size === 1 && !isDefined(input['price']);
        }

        return input['price'] === values.get('amount');
    }

    return (
        !UNSUPPORTED_DEADLINE.test(question) &&
        values.has('amount') &&
        input['target'] === values.get('amount') &&
        input['monthly'] === values.get('monthly') &&
        input['months'] === values.get('months') &&
        (values.has('months') || !DEADLINE.test(question.replaceAll(MONTHLY_PHRASE, ' ').replaceAll(ARRIVAL_PHRASE, ' ')))
    );
};
