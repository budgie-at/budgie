import { msg } from '@lingui/core/macro';

import type { ArticleRegistryEntryInterface } from '../../../../blog/interface/article-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */

export const ARTICLE_METADATA: ArticleRegistryEntryInterface = {
    slug: 'erste-george-pdf-statement-import',
    date: '2026-10-14',
    dateModified: '2026-12-10',
    author: 'Budgie Team',
    readingTimeMinutes: 7,
    title: msg`Import Erste Bank George PDF Statements`,
    description: msg`Step-by-step guide to downloading Austrian Erste Bank EUR Kontoauszüge from George as PDFs, importing bookings with IBAN matching, and updating safely.`,
    tags: ['erste', 'george', 'pdf', 'import', 'how-to'],
    seoKeywords: [
        'George Kontoauszug importieren',
        'Erste Bank Kontoauszug PDF Haushaltsbuch',
        'Haushaltsbuch App Kontoauszug importieren Österreich',
        'Erste George PDF statement import',
        'Erste Bank Austria budget app'
    ],
    seoDescription: msg`Download Austrian Erste Bank EUR statements from George as PDFs and import bookings into Budgie on-device with IBAN matching and deduplication.`,
    relatedArticleSlugs: [
        'uah-eur-budget-ukrainians-in-eu',
        'privat24-statement-excel-import',
        'cloud-budgeting-privacy-risks',
        'historical-exchange-rates-budget-analytics'
    ],
    relatedFeatureSlugs: ['erste-bank-pdf-import', 'eu-bank-sync', 'categorization-rules', 'multi-currency']
};

/* oxlint-enable lingui/no-unlocalized-strings */
