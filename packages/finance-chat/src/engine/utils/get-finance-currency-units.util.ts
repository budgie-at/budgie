import { LanguageEnum } from '@budgie/contracts';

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

export const getFinanceCurrencyUnits = (currency: string) =>
    Object.values(LanguageEnum).flatMap(language => [
        ...localizedUnits(currency, language, 'symbol'),
        ...localizedUnits(currency, language, 'name')
    ]);
