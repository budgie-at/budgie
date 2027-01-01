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
        monthlyRequest: 'how much(?:(?: should i| must i| do i need to| do i have to| would i need to)? (?:save|set aside))?',
        money: 'afford|costs?|price|save|saving|target',
        currencyWords: { USD: ['dollar', 'dollars', 'buck', 'bucks'], GBP: ['pound', 'pounds'], JPY: ['yen'] },
        foreignQualifier: 'canadian|australian|new zealand|hong kong|singapore|taiwanese|egyptian|lebanese|syrian|sudanese|cfa',
        scale: 'thousands?|millions?|billions?|trillions?|grand',
        deadline: 'by|before|until|next month',
        arrival: 'how many months|until (?:i|we) (?:have|reach|save)|by saving',
        unsupportedPeriod: 'years?|weeks?|days?|daily|weekly|yearly|annual(?:ly)?|per annum|/yr|/wk|quarters?|quarterly'
    },
    [LanguageEnum.DE]: {
        months: 'monat(?:e|en)?',
        monthly: 'im monat|pro monat|jeden monat|monatlich(?:e[mnrs]?)?|/monat',
        monthlyRequest: 'wie viel(?:(?: muss| sollte| müsste) ich)?(?: sparen| zurücklegen)?',
        money: 'leisten|kostet|preis|sparen|sparziel',
        currencyWords: { USD: ['dollar', 'dollars'], CHF: ['franken'], GBP: ['pfund'] },
        foreignQualifier: 'kanadisch|australisch|neuseeländisch|hongkong|singapur|ägyptisch|libanesisch|syrisch|sudanesisch',
        scale: 'tsd|mio|mrd|tausend|million(?:en)?|milliarden?',
        deadline: 'bis',
        arrival: 'wie viele monate|bis (?:ich|wir)(?= (?:\\p{Sc}|\\d))',
        unsupportedPeriod:
            'jahr(?:e|en)?|wochen?|tag(?:e|en)?|(?:(?:viertel)?jährlich|wöchentlich|täglich)(?:e[mnrs]?)?|quartal(?:e|en|s)?|quartalsweise'
    },
    [LanguageEnum.UK]: {
        months: 'місяц(?:ь|і|ів)',
        monthly: 'на місяць|щомісяця|щомісячн\\p{L}+|кожного місяця|/місяць|/міс',
        monthlyRequest: 'скільки(?: мені)?(?: потрібно| треба| слід)?(?: відкладати| заощаджувати)?',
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
        unsupportedPeriod:
            'рік|роки|років|тиждень|тижні|тижнів|день|дні|днів|щодня|щотижня|щороку|щорічно|квартал(?:и|ів)?|щокварталу|(?:щоденн|щотижнев|щорічн|(?:що)?квартальн)\\p{L}+'
    },
    [LanguageEnum.FR]: {
        months: 'mois',
        monthly: 'par mois|chaque mois|mensuel(?:les?|s|lement)?|/mois',
        monthlyRequest: 'combien(?: dois-je| faut-il| devrais-je)?(?: épargner| économiser| mettre de côté)?',
        money: 'payer|permettre|prix|épargner|économiser',
        currencyWords: { USD: ['dollar', 'dollars'], JPY: ['yen', 'yens'] },
        foreignQualifier: 'canadien|australien|néo-zélandais|de hong kong|de singapour|taïwanais|égyptien|libanais|syrien|soudanais',
        scale: 'mds?|mille|millions?|milliards?',
        deadline: "avant|d’ici|d'ici|jusqu’à|jusqu'à|jusqu’en|jusqu'en",
        arrival: 'combien de mois',
        unsupportedPeriod:
            'par an|chaque an|un an|ans|années?|semaines?|jours?|hebdomadaires?|(?:annuel|trimestriel)(?:les?|s|lement)?|quotidien(?:nes?|s|nement)?|trimestres?'
    },
    [LanguageEnum.ES]: {
        months: 'mes(?:es)?',
        monthly: 'al mes|por mes|cada mes|mensual(?:es|mente)?|/mes',
        monthlyRequest: 'cuánto(?: debo| necesito| tengo que| debería)?(?: ahorrar| guardar)?',
        money: 'permitir|permitirme|cuesta|precio|ahorrar',
        currencyWords: { USD: ['dólar', 'dólares', 'dolar', 'dolares'], GBP: ['libra', 'libras'], JPY: ['yen', 'yenes'] },
        foreignQualifier: 'canadiense|australian|neozeland|de hong kong|de singapur|taiwanés|egipci|libanés|siri|sudanes',
        scale: 'mil|millón|millones|billón|billones',
        deadline: 'hasta|antes de|para(?! (?:un|una|unos|unas) )',
        arrival: 'cuántos meses|para ahorrar',
        unsupportedPeriod:
            'años?|semanas?|días?|diari[oa]s?|diariamente|(?:semanal|anual|trimestral)(?:es|mente)?|trimestres?'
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
const UNSUPPORTED_PERIOD = new RegExp(`(?:^|[^\\p{L}])(?:${alternatives('unsupportedPeriod')})(?!\\p{L})`, 'iu');
const MONTHLY_PHRASE = new RegExp(`(?<!\\p{L})(?:${alternatives('monthly')})(?!\\p{L})`, 'giu');
const MONTHLY_REQUEST = new RegExp(`(?:^|[^\\p{L}])(?:${alternatives('monthlyRequest')})$`, 'iu');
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

const currencyUnits = (currency: string) => {
    const units = new Map([...SHORT_UNITS, ...CURRENCY_WORDS]);

    for (const language of Object.values(LanguageEnum)) {
        for (const unit of [...localizedUnits(currency, language, 'symbol'), ...localizedUnits(currency, language, 'name')]) {
            if (isNotEmptyString(unit) && !units.has(unit)) {
                units.set(unit, currency);
            }
        }
    }

    return units;
};

const numberPattern = (units: ReadonlyMap<string, string>) => {
    const aliases = [...units.keys()]
        .sort((first, second) => second.length - first.length)
        .map(unit => unit.replaceAll(/[.*+?^${}()|[\]\\]/gu, '\\$&'))
        .join('|');
    const currency = String.raw`(?:[a-z]{0,3}\p{Sc}|(?:${aliases}|${CURRENCY_CODES})(?!\p{L}))`;

    return new RegExp(String.raw`(?:(?<!\p{L})(${currency})\s*)?(\d+(?:(?:[.,'’]|\p{Zs}(?=\d{3}(?!\d)))\d+)*)(?:\s*(${currency}))?`, 'giu');
};

const acceptsCurrencyWord = (unit: string, suffix: string | undefined, after: string) => {
    const currency = CURRENCY_WORDS.get(unit);

    if (!isDefined(currency)) {
        return true;
    }

    const qualifier = QUALIFYING_CODE.exec(after)?.at(1);

    return isDefined(suffix) && !FOREIGN_QUALIFIER.test(after) && (!isDefined(qualifier) || qualifier === currency);
};

const acceptsBareValue = (key: string, before: string, after: string) =>
    key === 'months' || (MONEY_CONTEXT.test(before.trimEnd()) && (MONTHLY.test(after) || /^[?.!]*$/u.test(after)));

const requestsMonthlyAmount = (question: string, tool: FinanceChatToolEnum, values: ReadonlyMap<string, number>) => {
    const [phrase, extra] = question.matchAll(MONTHLY_PHRASE);

    return (
        tool === FinanceChatToolEnum.SAVINGS_PLAN &&
        values.has('months') &&
        isDefined(phrase) &&
        !isDefined(extra) &&
        MONTHLY_REQUEST.test(question.slice(0, phrase.index).trimEnd())
    );
};

const scenarioValues = (question: string, baseCurrency: string, tool: FinanceChatToolEnum) => {
    const values = new Map<string, number>();

    if (!/\d/u.test(question)) {
        return values;
    }

    if (!/^[A-Z]{3}$/u.test(baseCurrency) || UNSUPPORTED_PERIOD.test(question)) {
        return null;
    }

    const units = currencyUnits(baseCurrency);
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

        if (!isDefined(amount) || (isDefined(prefix) && isDefined(suffix)) || /[−+-]\s*$|[.,]$/u.test(before) || SCALE.test(after)) {
            return null;
        }

        const months = !isDefined(unit) && MONTHS.test(after);
        const key = months ? 'months' : amountKey(before, after);

        if (values.has(key) || after.startsWith('%')) {
            return null;
        }

        if (isDefined(unit) && ((units.get(unit) ?? unit) !== baseCurrency || !acceptsCurrencyWord(unit, suffix, after))) {
            return null;
        }

        if (!isDefined(unit) && !acceptsBareValue(key, before, after)) {
            return null;
        }

        values.set(key, amount);
    }

    if (hasMonthlyPhrase && !values.has('monthly')) {
        return requestsMonthlyAmount(question, tool, values) ? values : null;
    }

    return values;
};

export const hasSupportedFinanceScenario = (
    tool: FinanceChatToolEnum,
    input: unknown,
    ask: Pick<FinanceChatAskInterface, 'question' | 'baseCurrency'>
): boolean => {
    if ((tool !== FinanceChatToolEnum.MONEY_CHECK && tool !== FinanceChatToolEnum.SAVINGS_PLAN) || !isPlainRecord(input)) {
        return true;
    }

    const question = ask.question.replaceAll(/\/\s*/gu, ' /');
    const values = scenarioValues(question, ask.baseCurrency.toUpperCase(), tool);

    if (!isDefined(values)) {
        return false;
    }

    if (tool === FinanceChatToolEnum.MONEY_CHECK) {
        if (values.has('monthly')) {
            return values.size === 1 && !isDefined(input['price']);
        }

        return input['price'] === values.get('amount');
    }

    return (
        values.has('amount') &&
        input['target'] === values.get('amount') &&
        input['monthly'] === values.get('monthly') &&
        input['months'] === values.get('months') &&
        (values.has('months') || !DEADLINE.test(question.replaceAll(MONTHLY_PHRASE, ' ').replaceAll(ARRIVAL_PHRASE, ' ')))
    );
};
