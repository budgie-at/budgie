import { LanguageEnum } from '@budgie/contracts';

const PLAIN_CHARACTERS = new Map([
    ['’', "'"],
    ['ʼ', "'"],
    ['á', 'a'],
    ['é', 'e'],
    ['í', 'i'],
    ['ó', 'o'],
    ['ú', 'u']
]);

export const normalizeNumberWord = (word: string, language: LanguageEnum): string => {
    const normalized = word
        .toLowerCase()
        .replace('ß', 'ss')
        .replaceAll(/[’ʼáéíóú]/gu, character => PLAIN_CHARACTERS.get(character) ?? character);

    return language === LanguageEnum.FR ? normalized.replace(/^(vingt|cent)s$/u, '$1') : normalized;
};
