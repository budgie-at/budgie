import { LanguageEnum } from '@budgie/contracts';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { VOICE_WORD_PATTERN } from '../constant/voice-word-pattern.constant';

import { getVoiceNumberTable } from './get-voice-number-tables.util';
import { normalizeNumberWord } from './normalize-number-word.util';

import type { VoiceNumberTokenInterface } from '../interface/voice-number-token.interface';

const COMPOUND_THOUSAND_PATTERN = /(tausend)(und)?/iu;
const DIGIT_PATTERN = /^\d/u;
const REST_DIGITS_PATTERN = /^\d{3}$/u;
const GAP_PATTERN = /^[\s-]*$/u;
const CENT_PATTERN = /^cents?$/u;
const LONGEST_RUN = 8;
const THOUSAND = 1000;
const SMALLEST_BARE_AMOUNT = 10;
const AMBIGUOUS_WORDS = new Set(['cent', 'cents', 'elf', 'mil', 'once', 'seize']);

const splitThousandCompound = (word: string): readonly string[] => {
    const parts = word.split(COMPOUND_THOUSAND_PATTERN).filter(isNotEmptyString);
    const { connectors, multipliers, thousands } = getVoiceNumberTable(LanguageEnum.DE);
    const isNumber = parts
        .map(part => normalizeNumberWord(part, LanguageEnum.DE))
        .every(part => thousands.has(part) || connectors.has(part) || multipliers.has(part));

    return isNumber ? parts : [word];
};

const tokenize = (text: string): VoiceNumberTokenInterface[] => {
    const words = [...text.matchAll(VOICE_WORD_PATTERN)].flatMap(match => {
        const parts = splitThousandCompound(match[0]);

        return parts.map((word, position) => ({ word, start: match.index + parts.slice(0, position).join('').length }));
    });

    return words.map(({ word, start }, position) => {
        const previous = words.at(position - 1);

        return {
            word,
            start,
            end: start + word.length,
            isJoined: position > 0 && isDefined(previous) && GAP_PATTERN.test(text.slice(previous.start + previous.word.length, start))
        };
    });
};

const isThousandNext = (token: VoiceNumberTokenInterface | undefined, language: LanguageEnum): boolean =>
    isDefined(token) && token.isJoined && getVoiceNumberTable(language).thousands.has(normalizeNumberWord(token.word, language));

const readRuns = (tokens: readonly VoiceNumberTokenInterface[], language: LanguageEnum, table: ReadonlyMap<string, number>) => {
    const words = tokens.slice(0, LONGEST_RUN).map(token => normalizeNumberWord(token.word, language));
    const brokenAt = tokens.findIndex((token, position) => position > 0 && !token.isJoined);
    const joined = brokenAt > 0 ? words.slice(0, brokenAt) : words;

    return joined
        .map((_word, position) => {
            const value = table.get(joined.slice(0, position + 1).join(''));

            return isDefined(value) ? { value, length: position + 1 } : null;
        })
        .filter(isDefined)
        .reverse();
};

const readThousands = (tokens: readonly VoiceNumberTokenInterface[], language: LanguageEnum) => {
    const [{ word }] = tokens;
    const { multipliers, thousands } = getVoiceNumberTable(language);

    if (DIGIT_PATTERN.test(word)) {
        return isThousandNext(tokens.at(1), language) ? { value: Number(word.replace(',', '.')) * THOUSAND, length: 2 } : null;
    }

    const multiplier = readRuns(tokens, language, multipliers).find(run => isThousandNext(tokens.at(run.length), language));

    if (isDefined(multiplier)) {
        return { value: multiplier.value * THOUSAND, length: multiplier.length + 1 };
    }

    return thousands.has(normalizeNumberWord(word, language)) ? { value: THOUSAND, length: 1 } : null;
};

const readRest = (tokens: readonly VoiceNumberTokenInterface[], language: LanguageEnum) => {
    if (!(tokens.at(0)?.isJoined ?? false)) {
        return null;
    }

    const { connectors, numbers } = getVoiceNumberTable(language);
    const isConnected = connectors.has(normalizeNumberWord(tokens[0].word, language)) && (tokens.at(1)?.isJoined ?? false);
    const skipped = isConnected ? 1 : 0;
    const rest = tokens.slice(skipped);
    const amount = REST_DIGITS_PATTERN.test(rest[0].word)
        ? { value: Number(rest[0].word), length: 1 }
        : readRuns(rest, language, numbers).at(0);

    return isDefined(amount) ? { value: amount.value, length: amount.length + skipped } : null;
};

const readAmount = (tokens: readonly VoiceNumberTokenInterface[], language: LanguageEnum) => {
    const thousands = readThousands(tokens, language);

    if (!isDefined(thousands)) {
        return readRuns(tokens, language, getVoiceNumberTable(language).numbers).at(0) ?? null;
    }

    const rest = thousands.value % THOUSAND === 0 ? readRest(tokens.slice(thousands.length), language) : null;

    return isDefined(rest) ? { value: thousands.value + rest.value, length: thousands.length + rest.length } : thousands;
};

const readForeignAmount = (tokens: readonly VoiceNumberTokenInterface[], language: LanguageEnum) => {
    const readings = Object.values(LanguageEnum)
        .filter(candidate => candidate !== language)
        .map(candidate => readAmount(tokens, candidate))
        .filter(isDefined);
    const length = Math.max(...readings.map(reading => reading.length));
    const [best, ...others] = readings.filter(reading => reading.length === length);

    if (!isDefined(best) || others.some(other => other.value !== best.value)) {
        return null;
    }

    const words = tokens.slice(0, length).map(token => normalizeNumberWord(token.word, language));
    const isOwnWord = words.some(word => getVoiceNumberTable(language).vocabulary.has(word));

    return isOwnWord || words.some(word => CENT_PATTERN.test(word)) || (length === 1 && AMBIGUOUS_WORDS.has(words[0])) ? null : best;
};

export const convertNumberWords = (text: string, language: LanguageEnum, currencyTerms: readonly string[]): string => {
    const tokens = tokenize(text);
    let converted = '';
    let copiedUntil = 0;
    let position = 0;

    while (position < tokens.length) {
        const rest = tokens.slice(position);
        const amount = readAmount(rest, language) ?? readForeignAmount(rest, language);
        const length = amount?.length ?? 1;
        const [{ word, start, end }] = rest;
        const textAfter = text.slice(end).trimStart().toLowerCase();
        const isBeforeCurrency = currencyTerms.some(term => textAfter.startsWith(term) && !/^\p{L}/u.test(textAfter.slice(term.length)));
        const isBareAmount = (amount?.value ?? 0) >= SMALLEST_BARE_AMOUNT && !AMBIGUOUS_WORDS.has(word.toLowerCase());

        if (isDefined(amount) && (length > 1 || isBeforeCurrency || isBareAmount)) {
            converted += `${text.slice(copiedUntil, start)}${Math.round(amount.value * 100) / 100}`;
            copiedUntil = rest[length - 1].end;
        }

        position += length;
    }

    return `${converted}${text.slice(copiedUntil)}`;
};
