import { msg } from '@lingui/core/macro';

import type { ArticleRegistryEntryInterface } from '../../../../blog/interface/article-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */

export const ARTICLE_METADATA: ArticleRegistryEntryInterface = {
    slug: 'uah-eur-budget-ukrainians-in-eu',
    date: '2026-10-14',
    dateModified: '2026-12-10',
    author: 'Budgie Team',
    readingTimeMinutes: 8,
    title: msg`UAH & EUR Budgeting for Ukrainians in the EU`,
    description: msg`Combine Monobank, Privat24, Erste Bank George, N26, and Trade Republic into one UAH and EUR budget with historical FX rates, iCloud family sharing, and runway.`,
    tags: ['multi-currency', 'monobank', 'erste-bank', 'net-worth', 'exchange-rates'],
    seoKeywords: [
        'UAH and EUR accounts in one app',
        'budget app for Ukrainians in the EU',
        'track expenses in hryvnia and euro',
        'Monobank and EU bank in one budget',
        'multi-currency budget abroad'
    ],
    seoDescription: msg`Unify Monobank, Privat24, Erste George, and EU banks like N26 in one UAH+EUR budget with historical FX rates, shared family accounts, and runway.`,
    relatedArticleSlugs: [
        'erste-george-pdf-statement-import',
        'privat24-statement-excel-import',
        'monobank-api-token',
        'historical-exchange-rates-budget-analytics'
    ],
    relatedFeatureSlugs: ['multi-currency', 'eu-bank-sync', 'family-sharing', 'sinking-funds']
};

/* oxlint-enable lingui/no-unlocalized-strings */
