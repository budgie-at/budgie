import type { LanguageEnum } from '@budgie/contracts';

export const formatFinanceCategoryShare = (share: number, language: LanguageEnum): string => {
    const minimum = 0.001;
    const maximum = 1 - minimum;
    const precision = share < 0.1 || share > 0.99 ? 1 : 0;
    const formatter = new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: precision });

    if (share < minimum) {
        return `<${formatter.format(minimum)}`;
    }

    return share > maximum && share < 1 ? `>${formatter.format(maximum)}` : formatter.format(share);
};
