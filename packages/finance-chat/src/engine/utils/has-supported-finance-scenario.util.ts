import { CurrencyEnum, LanguageEnum } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import { isPlainRecord } from '../type-guard/is-plain-record.type-guard';

import { parseFinanceNumber } from './parse-finance-number.util';

import type { FinanceChatAskInterface } from '../interface/finance-chat-ask.interface';

const TERMS = {
    [LanguageEnum.EN]: {
        months: 'months?', monthly: 'a month|per month|each month|monthly|/month', money: 'afford|costs?|price|save|saving|target',
        scale: 'thousands?|millions?|billions?|trillions?|grand', deadline: 'by|before|years?|weeks?|days?|next month|weekly|yearly|annually'
    },
    [LanguageEnum.DE]: {
        months: 'monat(?:e|en)?', monthly: 'im monat|pro monat|monatlich|/monat', money: 'leisten|kostet|preis|sparen|sparziel',
        scale: 'tausend|million(?:en)?|milliarden?', deadline: 'bis|jahr(?:e|en)?|wochen?|tag(?:e|en)?|jährlich|wöchentlich'
    },
    [LanguageEnum.UK]: {
        months: 'місяц(?:ь|і|ів)', monthly: 'на місяць|щомісяця|/міс', money: 'дозволити|коштує|ціна|заощадити|накопичити',
        scale: 'тис|тисяч[аі]?|млн|млрд|мільйон(?:и|ів)?|мільярд(?:и|ів)?', deadline: 'до|рік|роки|років|тижні|днів'
    },
    [LanguageEnum.FR]: {
        months: 'mois', monthly: 'par mois|chaque mois|mensuellement|/mois', money: 'payer|permettre|prix|épargner|économiser',
        scale: 'mille|millions?|milliards?', deadline: "avant|ans?|années?|semaines?|jours?|d’ici|d'ici"
    },
    [LanguageEnum.ES]: {
        months: 'mes(?:es)?', monthly: 'al mes|por mes|cada mes|mensualmente|/mes', money: 'permitir|permitirme|cuesta|precio|ahorrar',
        scale: 'mil|millón|millones|billón|billones', deadline: 'antes de|para|años?|semanas?|días?'
    }
} satisfies Record<LanguageEnum, Record<string, string>>;

const alternatives = (key: keyof typeof TERMS[LanguageEnum.EN]) => Object.values(TERMS).map(words => words[key]).join('|');
const MONTHS = new RegExp(`^(?:${alternatives('months')})(?!\\p{L})`, 'iu');
const MONTHLY = new RegExp(`^(?:${alternatives('monthly')})(?!\\p{L})`, 'iu');
const MONEY_CONTEXT = new RegExp(`(?:^|[^\\p{L}])(?:${alternatives('money')})$`, 'iu');
const SCALE = new RegExp(`^(?:k|m|b|bn|mn|${alternatives('scale')})(?!\\p{L})`, 'iu');
const DEADLINE = new RegExp(`(?:^|[^\\p{L}])(?:${alternatives('deadline')})(?!\\p{L})`, 'iu');
const SYMBOLS = new Map([['€', CurrencyEnum.EUR], ['$', CurrencyEnum.USD], ['£', CurrencyEnum.GBP], ['₴', CurrencyEnum.UAH]]);
const CURRENCY = `(?:\\p{Sc}|(?:${Object.values(CurrencyEnum).join('|')})(?!\\p{L}))`;
const NUMBER = new RegExp(
    String.raw`(?:(${CURRENCY})\s*)?(\d+(?:(?:[.,'’]|\p{Zs}(?=\d{3}(?!\d)))\d+)*)(?:\s*(${CURRENCY}))?`,
    'giu'
);

const scenarioValues = (question: string, baseCurrency: string) => {
    const values = new Map<string, number>();

    for (const match of question.matchAll(NUMBER)) {
        const [, prefix, token, suffix] = match;
        const before = question.slice(0, match.index);
        const after = question.slice(match.index + match[0].length).trimStart();
        const unit = prefix ?? suffix;
        const amount = parseFinanceNumber(token);

        if (
            !isDefined(amount) ||
            (isDefined(prefix) && isDefined(suffix)) ||
            /[−+-]\s*$|[.,]$/u.test(before) ||
            SCALE.test(after)
        ) {
            return null;
        }

        const months = !isDefined(unit) && MONTHS.test(after);
        const key = months ? 'months' : MONTHLY.test(after) ? 'monthly' : 'amount';

        if (values.has(key) || after.startsWith('%')) {
            return null;
        }

        if (isDefined(unit) && (SYMBOLS.get(unit) ?? unit.toUpperCase()) !== baseCurrency.toUpperCase()) {
            return null;
        }

        if (!isDefined(unit) && !months && (!MONEY_CONTEXT.test(before.trimEnd()) || (key === 'amount' && !/^[?.!]*$/u.test(after)))) {
            return null;
        }

        values.set(key, amount);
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

    if (tool === FinanceChatToolEnum.MONEY_CHECK && !isDefined(input['price'])) {
        return true;
    }

    const values = scenarioValues(ask.question, ask.baseCurrency);

    if (!isDefined(values) || !values.has('amount')) {
        return false;
    }

    if (tool === FinanceChatToolEnum.MONEY_CHECK) {
        return !values.has('monthly') && input['price'] === values.get('amount');
    }

    return (
        input['target'] === values.get('amount') &&
        input['monthly'] === values.get('monthly') &&
        input['months'] === values.get('months') &&
        (values.has('months') || !DEADLINE.test(ask.question))
    );
};
