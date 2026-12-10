import { msg } from '@lingui/core/macro';

import type { ArticleRegistryEntryInterface } from '../../../../blog/interface/article-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */

export const ARTICLE_METADATA: ArticleRegistryEntryInterface = {
    slug: 'monobank-api-token',
    date: '2026-10-14',
    dateModified: '2026-12-10',
    author: 'Budgie Team',
    readingTimeMinutes: 7,
    title: msg`Monobank API Token: Setup, Security & Limits`,
    description: msg`Generate a read-only personal Monobank token at api.monobank.ua, link cards and jars directly from your phone, understand rate limits, and rotate tokens safely.`,
    tags: ['monobank', 'bank-sync', 'how-to'],
    seoKeywords: [
        'токен monobank',
        'monobank api токен',
        'як підключити монобанк до трекера витрат',
        'monobank api token',
        'monobank expense tracker'
    ],
    seoDescription: msg`Create a read-only Monobank API token at api.monobank.ua, connect cards and jars straight from your phone, manage rate limits, and rotate access safely.`,
    relatedArticleSlugs: [
        'monobank-expense-tracking',
        'uah-eur-budget-ukrainians-in-eu',
        'privat24-statement-excel-import',
        'cloud-budgeting-privacy-risks'
    ],
    relatedFeatureSlugs: ['monobank-sync', 'bank-integration-management', 'bank-resync-window']
};

/* oxlint-enable lingui/no-unlocalized-strings */
