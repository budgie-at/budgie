import { describe, expect, it } from 'bun:test';

import { LanguageEnum } from '@budgie/contracts';

import { convertNumberWords } from '../src/voice/utils/convert-number-words.util';

const convert = (language: LanguageEnum, text: string) => convertNumberWords(text, language, ['euros']);

describe('convertNumberWords', () => {
    it('leaves ordinary words and uncertain amounts untouched', () => {
        const untouched: readonly (readonly [LanguageEnum, string])[] = [
            [LanguageEnum.EN, 'coffee six cents'],
            [LanguageEnum.EN, 'six cents euros'],
            [LanguageEnum.EN, 'mil gracias'],
            [LanguageEnum.ES, 'mil gracias'],
            [LanguageEnum.EN, 'once a week cleaning'],
            [LanguageEnum.ES, 'once a week cleaning'],
            [LanguageEnum.EN, 'the elf costume'],
            [LanguageEnum.DE, 'ein cent']
        ];

        for (const [language, text] of untouched) {
            expect(convert(language, text)).toBe(text);
        }
    });

    it('reads the app language first and another one only when unambiguous', () => {
        expect(convert(LanguageEnum.FR, 'six cents euros')).toBe('600 euros');
        expect(convert(LanguageEnum.EN, 'таксі двісті сорок')).toBe('таксі 240');
        expect(convert(LanguageEnum.DE, 'кава 2 тисячі')).toBe('кава 2000');
        expect(convert(LanguageEnum.EN, 'gasolina mil doscientos')).toBe('gasolina 1200');
        expect(convert(LanguageEnum.EN, 'fifty cent')).toBe('50 cent');
    });
});
