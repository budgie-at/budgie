import { msg } from '@lingui/core/macro';

import type { ArticleRegistryEntryInterface } from '../../../../blog/interface/article-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */

export const ARTICLE_METADATA: ArticleRegistryEntryInterface = {
    slug: 'mint-shutdown-private-alternative',
    date: '2026-05-07',
    dateModified: '2026-12-10',
    author: 'Budgie Team',
    readingTimeMinutes: 6,
    title: msg`Private Offline Mint Alternatives (2026 Guide)`,
    description: msg`Why moving from Mint to another cloud tracker repeats the same shutdown risk, and how to switch to a free, offline-first app you actually control.`,
    tags: ['mint-alternatives', 'offline-first', 'privacy', 'on-device', 'cloud-shutdown'],
    seoKeywords: ['Mint shutdown alternative', 'private Mint replacement', 'offline budget app after Mint', 'free Mint alternative 2026'],
    seoDescription: msg`Mint shut down in 2024 and left millions moving to new cloud apps. Learn why offline-first trackers like Budgie last longer and how to migrate cleanly.`,
    relatedArticleSlugs: [
        'ynab-alternatives-privacy',
        'cloud-budgeting-privacy-risks',
        'local-first-movement-developers',
        'historical-exchange-rates-budget-analytics'
    ],
    relatedFeatureSlugs: ['csv-import', 'monobank-sync', 'budget-planning', 'multi-currency']
};

/* oxlint-enable lingui/no-unlocalized-strings */
