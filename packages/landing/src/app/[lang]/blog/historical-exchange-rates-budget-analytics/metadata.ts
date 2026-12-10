import { msg } from '@lingui/core/macro';

import type { ArticleRegistryEntryInterface } from '../../../../blog/interface/article-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */

export const ARTICLE_METADATA: ArticleRegistryEntryInterface = {
    slug: 'historical-exchange-rates-budget-analytics',
    date: '2026-05-26',
    dateModified: '2026-12-10',
    author: 'Budgie Team',
    readingTimeMinutes: 6,
    title: msg`Historical Exchange Rates in Budget Analytics`,
    description: msg`Why multi-currency budgets need transaction-date exchange rates instead of today's spot rate, and how Budgie keeps historical spending and net worth accurate.`,
    tags: ['multi-currency', 'exchange-rates', 'analytics', 'csv-import', 'bank-sync'],
    seoKeywords: [
        'historical exchange rates budget app',
        'multi currency expense tracker analytics',
        'transaction date exchange rate',
        'CSV import currency conversion'
    ],
    seoDescription: msg`Why multi-currency budgets need transaction-date exchange rates instead of today's rate, plus a worked example and how Budgie tracks history and net worth.`,
    relatedArticleSlugs: ['uah-eur-budget-ukrainians-in-eu', 'mint-shutdown-private-alternative', 'cloud-budgeting-privacy-risks'],
    relatedFeatureSlugs: ['multi-currency', 'spending-analytics', 'net-worth-tracker', 'csv-import']
};

/* oxlint-enable lingui/no-unlocalized-strings */
