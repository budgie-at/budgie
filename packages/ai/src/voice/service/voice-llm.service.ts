import { CurrencyEnum, LanguageEnum } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import { ChatInvoker } from '../../chat/service/chat-invoker.service';
import { ITEM_EXTRACTION_PROMPT, VOICE_EXTRACTION_GENERATION_OPTIONS } from '../constant/voice-prompt.constant';
import { VOICE_WORD_PATTERN } from '../constant/voice-word-pattern.constant';
import { ExtractedVoiceTransactionInterface } from '../interface/extracted-voice-transaction.interface';
import { isCurrencyEnum } from '../type-guard/is-currency-enum.type-guard';
import { convertNumberWords } from '../utils/convert-number-words.util';
import { getVoiceNumberTable } from '../utils/get-voice-number-tables.util';
import { normalizeNumberWord } from '../utils/normalize-number-word.util';

export class VoiceLlmService extends Context.Service<VoiceLlmService>()('@budgie/ai/VoiceLlmService', {
    make: Effect.gen(function* () {
        const chat = yield* ChatInvoker;

        const escapeRegex = (term: string): string => term.replaceAll(/[.*+?^${}()|[\]\\]/gu, '\\$&');

        const buildAlternation = (terms: readonly string[]): string =>
            [...terms]
                .sort((firstTerm, secondTerm) => secondTerm.length - firstTerm.length)
                .map(term => escapeRegex(term))
                .join('|');

        const SUPPORTED_VOICE_CURRENCIES = [CurrencyEnum.UAH, CurrencyEnum.USD, CurrencyEnum.EUR] as const;

        const CURRENCY_TERMS_BY_LANGUAGE: Record<
            CurrencyEnum.UAH | CurrencyEnum.USD | CurrencyEnum.EUR,
            Record<LanguageEnum, readonly string[]>
        > = {
            [CurrencyEnum.UAH]: {
                [LanguageEnum.UK]: ['грн', 'гривень', 'гривня', 'гривні', 'гривен', '₴'],
                [LanguageEnum.EN]: ['uah', 'hryvnia', 'hryvnias'],
                [LanguageEnum.DE]: ['uah', 'hrywnja'],
                [LanguageEnum.ES]: ['uah', 'grivna', 'grivnas'],
                [LanguageEnum.FR]: ['uah', 'hryvnia', 'hryvnias']
            },
            [CurrencyEnum.USD]: {
                [LanguageEnum.EN]: ['usd', '$', 'dollar', 'dollars', 'buck', 'bucks', 'dol'],
                [LanguageEnum.UK]: ['долар', 'доларів', 'долари'],
                [LanguageEnum.DE]: ['dollar', 'dollars'],
                [LanguageEnum.ES]: ['dólar', 'dólares', 'dolar', 'dolares'],
                [LanguageEnum.FR]: ['dollar', 'dollars']
            },
            [CurrencyEnum.EUR]: {
                [LanguageEnum.EN]: ['eur', '€', 'euro', 'euros'],
                [LanguageEnum.UK]: ['євро', 'євра'],
                [LanguageEnum.DE]: ['euro', 'euros'],
                [LanguageEnum.ES]: ['euro', 'euros'],
                [LanguageEnum.FR]: ['euro', 'euros']
            }
        };

        const findCurrencyByTerm = (term: string): CurrencyEnum | null => {
            const normalized = term.toLowerCase();

            for (const currency of SUPPORTED_VOICE_CURRENCIES) {
                const allTerms = Object.values(CURRENCY_TERMS_BY_LANGUAGE[currency]).flat();
                if (allTerms.includes(normalized)) {
                    return currency;
                }
            }

            return null;
        };

        const EXTRACTED_ITEM_SCHEMA = Schema.Struct({
            description: Schema.String,
            amount: Schema.Finite.check(Schema.isGreaterThan(0)),
            currency: Schema.String.pipe(Schema.NullOr, Schema.optional)
        });

        const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

        const decodeItem = Schema.decodeUnknownOption(EXTRACTED_ITEM_SCHEMA);

        const ITEM_SEPARATORS_BY_LANGUAGE: Record<LanguageEnum, readonly string[]> = {
            [LanguageEnum.EN]: ['and'],
            [LanguageEnum.UK]: ['і', 'та'],
            [LanguageEnum.DE]: ['und'],
            [LanguageEnum.ES]: ['y', 'e'],
            [LanguageEnum.FR]: ['et']
        };

        const UNFINISHED_WORDS_BY_LANGUAGE: Record<LanguageEnum, readonly string[]> = {
            [LanguageEnum.EN]: [
                'point',
                'dot',
                'comma',
                'half',
                'quarter',
                'quarters',
                'cent',
                'cents',
                'grand',
                'k',
                'lakh',
                'lakhs',
                'crore',
                'crores'
            ],
            [LanguageEnum.UK]: [
                'кома',
                'цілих',
                'пів',
                'половиною',
                'півтора',
                'півтори',
                'копійка',
                'копійки',
                'копійок',
                'цент',
                'центи',
                'центів',
                'штука',
                'штуки',
                'штук',
                'косар',
                'косаря',
                'косарі',
                'косарів'
            ],
            [LanguageEnum.DE]: ['punkt', 'komma', String.raw`\p{L}*halb\p{L}*`, 'cent', 'cents', 'riesen'],
            [LanguageEnum.ES]: ['punto', 'coma', 'medio', 'media', 'céntimo', 'céntimos', 'centavo', 'centavos'],
            [LanguageEnum.FR]: ['point', 'virgule', 'demi', 'demie', 'centime', 'centimes']
        };

        const UNFINISHED_PATTERN = new RegExp(
            String.raw`(?<!\p{L})(?:${Object.values(UNFINISHED_WORDS_BY_LANGUAGE).flat().join('|')}|(?:a|con)(?=\s\d))(?!\p{L})|\d\p{L}`,
            'iu'
        );

        const ALL_CURRENCY_TERMS = Object.values(CURRENCY_TERMS_BY_LANGUAGE).flatMap(byLanguage => Object.values(byLanguage).flat());

        const ALL_ITEM_SEPARATORS = Object.values(ITEM_SEPARATORS_BY_LANGUAGE).flat();

        const AMOUNT_PATTERN = new RegExp(String.raw`(\d+(?:[.,]\d+)?)\s*(${buildAlternation(ALL_CURRENCY_TERMS)})?`, 'iu');

        const ITEM_SEPARATOR_PATTERN = new RegExp(String.raw`;+|,(?!\d)|\s+(?:${buildAlternation(ALL_ITEM_SEPARATORS)})\s+`, 'iu');

        const DIGIT_PATTERN = /\d/u;

        const NUMBER_PATTERN = /\d+(?:[.,]\d+)?/gu;

        const CURRENCY_TERM_PATTERN = new RegExp(String.raw`(^|\s+)(${buildAlternation(ALL_CURRENCY_TERMS)})(?=$|\s+|[.,!?])`, 'giu');

        const cleanVoiceDescription = (description: string): string =>
            description
                .replaceAll(CURRENCY_TERM_PATTERN, ' ')
                .replaceAll(/(?:^|\s)[-–—−]+(?:\s|$)/gu, ' ')
                .replaceAll(/\s+/gu, ' ')
                .replaceAll(/^[-–—−.,!?\s]+|[-–—−.,!?\s]+$/gu, '')
                .trim();

        const findCurrencyInSegment = (segment: string): CurrencyEnum | null => {
            const match = segment.match(CURRENCY_TERM_PATTERN);
            const currencyTerm = match?.at(0)?.trim();

            return isNotEmptyString(currencyTerm) ? findCurrencyByTerm(currencyTerm) : null;
        };

        const normalizeVoiceCurrency = (currency: string | undefined): CurrencyEnum | null => {
            if (!isNotEmptyString(currency)) {
                return null;
            }

            return findCurrencyByTerm(currency);
        };

        const parseVoiceSegment = (segment: string): ExtractedVoiceTransactionInterface | null => {
            const match = segment.match(AMOUNT_PATTERN);

            if (!isDefined(match) || !isDefined(match.index)) {
                return null;
            }

            const amount = Number(match[1].replace(',', '.'));

            if (!Number.isFinite(amount) || amount <= 0) {
                return null;
            }

            const beforeAmount = segment.slice(0, match.index).trim();
            const afterAmount = segment.slice(match.index + match[0].length).trim();
            const description = cleanVoiceDescription([beforeAmount, afterAmount].filter(isNotEmptyString).join(' '));

            if (!isNotEmptyString(description)) {
                return null;
            }

            return {
                amount,
                currency: normalizeVoiceCurrency(match[2]) ?? findCurrencyInSegment(segment),
                description
            };
        };

        const parseSimpleVoiceTransactions = (text: string): ExtractedVoiceTransactionInterface[] =>
            text
                .split(ITEM_SEPARATOR_PATTERN)
                .map(segment => segment.trim())
                .filter(isNotEmptyString)
                .map(segment => parseVoiceSegment(segment))
                .filter(isDefined);

        const isNumberWord = (word: string): boolean =>
            Object.values(LanguageEnum).some(language => getVoiceNumberTable(language).vocabulary.has(normalizeNumberWord(word, language)));

        const hasVoiceAmountSignal = (text: string): boolean => {
            if (!isNotEmptyString(text)) {
                return false;
            }
            if (DIGIT_PATTERN.test(text) || isDefined(text.match(CURRENCY_TERM_PATTERN))) {
                return true;
            }

            return (text.match(VOICE_WORD_PATTERN) ?? []).some(isNumberWord);
        };

        const isNumberOnly = (description: string): boolean =>
            description.split(/[\s-]+/u).every(word => DIGIT_PATTERN.test(word) || isNumberWord(word));

        const isPartlyRead = (text: string, isConverted: boolean): boolean =>
            text.split(ITEM_SEPARATOR_PATTERN).some(segment => {
                const words = segment.match(VOICE_WORD_PATTERN) ?? [];
                const amountPosition = words.findIndex(word => DIGIT_PATTERN.test(word));

                if (!isConverted) {
                    return amountPosition === -1 && words.slice(-1).some(isNumberWord);
                }

                const isDropped = amountPosition !== -1 && !isDefined(parseVoiceSegment(segment));
                const hasSecondCurrency = isDefined(segment.replace(AMOUNT_PATTERN, ' ').match(CURRENCY_TERM_PATTERN));

                return isDropped || hasSecondCurrency || words.slice(Math.max(0, amountPosition - 1)).some(isNumberWord);
            });

        const hasSeveralNumbersInSegment = (text: string): boolean =>
            text.split(ITEM_SEPARATOR_PATTERN).some(segment => [...segment.matchAll(NUMBER_PATTERN)].length > 1);

        const validateCurrency = (currency: string | null | undefined): CurrencyEnum | null => {
            if (!isDefined(currency)) {
                return null;
            }

            const normalized = currency.toUpperCase();

            return isCurrencyEnum(normalized) ? normalized : null;
        };

        const mapToTransaction = (item: typeof EXTRACTED_ITEM_SCHEMA.Type): ExtractedVoiceTransactionInterface => ({
            description: item.description,
            amount: item.amount,
            currency: validateCurrency(item.currency)
        });

        const fixMalformedJson = (text: string): string => {
            let cleaned = text.trim();

            const codeBlockMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/u);
            if (isDefined(codeBlockMatch)) {
                cleaned = codeBlockMatch[1].trim();
            }

            cleaned = cleaned.slice(Math.max(0, cleaned.search(/[[{]/u)));

            if (!cleaned.startsWith('[') && cleaned.includes('{')) {
                cleaned = `[${cleaned}`;
            }

            if (!cleaned.endsWith(']') && cleaned.includes('}')) {
                cleaned = `${cleaned}]`;
            }

            cleaned = cleaned.replaceAll(/,\s*\]/gu, ']');
            cleaned = cleaned.replaceAll(/\}\s*\{/gu, '},{');

            return cleaned;
        };

        const parseExtractionResponse = (response: string): ExtractedVoiceTransactionInterface[] => {
            const parsed = decodeJson(fixMalformedJson(response));

            if (Option.isNone(parsed)) {
                return [];
            }

            const items = Array.isArray(parsed.value) ? parsed.value : [parsed.value];

            return items
                .map(item => decodeItem(item))
                .filter(Option.isSome)
                .map(item => mapToTransaction(item.value));
        };

        const extractTransactions = Effect.fn('VoiceLlmService.extractTransactions')(function* (
            spokenText: string,
            language: LanguageEnum
        ) {
            const convertedText = convertNumberWords(spokenText, language, ALL_CURRENCY_TERMS);
            const isConverted = convertedText !== spokenText;
            const isCrowded = isConverted && hasSeveralNumbersInSegment(convertedText);
            const isUnread =
                isPartlyRead(convertedText, isConverted) ||
                (isConverted && UNFINISHED_PATTERN.test(convertedText)) ||
                (isCrowded && DIGIT_PATTERN.test(spokenText));
            const text = isUnread ? spokenText : convertedText;
            const simpleTransactions = isUnread || isCrowded ? [] : parseSimpleVoiceTransactions(text);

            if (isNotEmptyArray(simpleTransactions)) {
                return simpleTransactions;
            }

            if (!hasVoiceAmountSignal(convertedText)) {
                return [];
            }

            const response = yield* chat.generate(ITEM_EXTRACTION_PROMPT, text, VOICE_EXTRACTION_GENERATION_OPTIONS);
            const items = parseExtractionResponse(response);

            if (text.split(ITEM_SEPARATOR_PATTERN).length > 1) {
                return items;
            }

            const distinctItems = items.filter(
                (item, index) =>
                    !isNumberOnly(item.description.trim()) ||
                    !items.some((other, otherIndex) => otherIndex !== index && other.amount === item.amount)
            );

            return distinctItems.length === 1
                ? distinctItems.map(item => ({ ...item, currency: item.currency ?? findCurrencyInSegment(text) }))
                : items;
        });

        return { extractTransactions };
    })
}) {
    static readonly layer = Layer.effect(VoiceLlmService, VoiceLlmService.make);
}
