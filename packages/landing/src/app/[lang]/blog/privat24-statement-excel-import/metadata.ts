import { msg } from '@lingui/core/macro';

import type { ArticleRegistryEntryInterface } from '../../../../blog/interface/article-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */

export const ARTICLE_METADATA: ArticleRegistryEntryInterface = {
    slug: 'privat24-statement-excel-import',
    date: '2026-10-14',
    dateModified: '2026-12-10',
    author: 'Budgie Team',
    readingTimeMinutes: 7,
    title: msg`Privat24 Excel Export & Budgie Import Guide`,
    description: msg`How to export UAH, USD, and EUR card statements from Privat24 as Excel spreadsheets, import them into Budgie with categories and FX rates intact, and refresh later.`,
    tags: ['privatbank', 'privat24', 'excel', 'import', 'how-to'],
    seoKeywords: [
        'виписка приват24 excel',
        'як імпортувати виписку приват24',
        'як вивантажити виписку з приват24',
        'Privat24 Excel statement import',
        'PrivatBank multi-currency tracker'
    ],
    seoDescription: msg`Export Privat24 UAH, USD, or EUR card statements to Excel and import them into Budgie with categories, bank fees, and card FX rates preserved locally.`,
    relatedArticleSlugs: [
        'uah-eur-budget-ukrainians-in-eu',
        'monobank-api-token',
        'erste-george-pdf-statement-import',
        'pay-in-parts-purchases'
    ],
    relatedFeatureSlugs: ['privatbank-import', 'bank-fee-tracking', 'bulk-categorize-transactions', 'multi-currency']
};

/* oxlint-enable lingui/no-unlocalized-strings */
