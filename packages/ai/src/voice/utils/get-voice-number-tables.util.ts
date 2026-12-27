import { LanguageEnum } from '@budgie/contracts';
import { toCardinal as toGermanWords } from 'n2words/de-DE';
import { toCardinal as toEnglishWords } from 'n2words/en-US';
import { toCardinal as toSpanishWords } from 'n2words/es-ES';
import { toCardinal as toFrenchWords } from 'n2words/fr-FR';
import { toCardinal as toUkrainianWords } from 'n2words/uk-UA';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { normalizeNumberWord } from './normalize-number-word.util';

import type { VoiceNumberTableInterface } from '../interface/voice-number-table.interface';

const LARGEST_GROUP = 999;
const THOUSAND = 1000;
const HUNDRED = 100;
const LARGEST_HUNDREDS = 99;
const MILLION = THOUSAND * THOUSAND;
const UNCONVERTED_NUMBERS = [0, 1, 2, 5].map(count => count * MILLION);

const LANGUAGE_SOURCES: Record<
    LanguageEnum,
    {
        readonly spell: (value: number) => readonly string[];
        readonly thousands: readonly string[];
        readonly connectors: readonly string[];
        readonly leadingOne: string | null;
    }
> = {
    [LanguageEnum.EN]: {
        spell: value => [toEnglishWords(value), toEnglishWords(value).replace('hundred ', 'hundred and ')],
        thousands: ['thousand'],
        connectors: ['and'],
        leadingOne: 'one'
    },
    [LanguageEnum.DE]: {
        spell: value => {
            const words = toGermanWords(value);

            return [words, words.replace(/eins$/u, 'ein'), words.replace(/hundert(?=\p{L})/u, 'hundertund')];
        },
        thousands: ['tausend'],
        connectors: ['und'],
        leadingOne: 'ein'
    },
    [LanguageEnum.UK]: {
        spell: value => {
            const feminine = toUkrainianWords(value, { gender: 'feminine' });

            return [toUkrainianWords(value), feminine, feminine.replace(/одна$/u, 'одну')];
        },
        thousands: ['тисяча', 'тисячу', 'тисячі', 'тисяч'],
        connectors: [],
        leadingOne: null
    },
    [LanguageEnum.ES]: {
        spell: value => {
            const masculine = toSpanishWords(value);

            return [masculine, masculine.replace(/uno$/u, 'un'), toSpanishWords(value, { gender: 'feminine' })];
        },
        thousands: ['mil'],
        connectors: ['y'],
        leadingOne: null
    },
    [LanguageEnum.FR]: { spell: value => [toFrenchWords(value)], thousands: ['mille'], connectors: ['et'], leadingOne: null }
};

const buildTable = (language: LanguageEnum): VoiceNumberTableInterface => {
    const { spell, thousands, connectors, leadingOne } = LANGUAGE_SOURCES[language];
    const numbers = new Map<string, number>();
    const multipliers = new Map<string, number>();
    const vocabulary = new Set<string>(thousands);
    const thousandSuffix = new RegExp(String.raw`\s*(?:${thousands.join('|')})$`, 'u');

    const add = (tables: readonly Map<string, number>[], spelled: string, value: number): void => {
        const words = spelled
            .split(/[\s-]+/u)
            .map(word => normalizeNumberWord(word, language))
            .filter(isNotEmptyString);
        const key = words.join('');

        words.filter(word => !connectors.includes(word)).forEach(word => vocabulary.add(word));

        if (isNotEmptyString(key)) {
            tables.forEach(table => table.set(key, value));
        }
        if (isDefined(leadingOne) && /^hund(?:red|ert)/u.test(key.slice(leadingOne.length)) && key.startsWith(leadingOne)) {
            add(tables, key.slice(leadingOne.length), value);
        }
    };

    for (let value = 1; value <= LARGEST_GROUP; value += 1) {
        const spellings = new Set(spell(value));
        const thousandSpellings = new Set(spell(value * THOUSAND).map(spelled => spelled.replace(thousandSuffix, '')));

        spellings.forEach(spelled => void add([numbers, multipliers], spelled, value));
        thousandSpellings.forEach(spelled => {
            if (!spellings.has(spelled)) {
                add([multipliers], spelled, value);
            }
        });
    }

    if (isDefined(leadingOne)) {
        const hundred = spell(HUNDRED)[0].replace(new RegExp(String.raw`^${leadingOne}\s*`, 'u'), '');

        for (let value = 11; value <= LARGEST_HUNDREDS; value += 1) {
            if (value % 10 > 0) {
                add([numbers], `${spell(value)[0]} ${hundred}`, value * HUNDRED);
            }
        }
    }

    UNCONVERTED_NUMBERS.forEach(value => void add([], spell(value)[0], value));

    return { numbers, multipliers, thousands: new Set(thousands), connectors: new Set(connectors), vocabulary };
};

const builtTables = new Map<LanguageEnum, VoiceNumberTableInterface>();

export const getVoiceNumberTable = (language: LanguageEnum): VoiceNumberTableInterface => {
    const table = builtTables.get(language) ?? buildTable(language);

    builtTables.set(language, table);

    return table;
};
