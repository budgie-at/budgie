import { msg } from '@lingui/core/macro';

import type { ArticleRegistryEntryInterface } from '../../../../blog/interface/article-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */

export const ARTICLE_METADATA: ArticleRegistryEntryInterface = {
    slug: 'ynab-alternatives-privacy',
    date: '2025-02-03',
    dateModified: '2026-12-10',
    author: 'Budgie Team',
    readingTimeMinutes: 6,
    title: msg`Best YNAB Alternatives for Privacy in 2026`,
    description: msg`An honest 2026 comparison of private YNAB replacements—covering storage models, bank sync, mobile support, and step-by-step migration.`,
    tags: ['ynab', 'alternatives', 'privacy', 'comparison', 'budgeting', 'offline-first', 'source-available'],
    seoKeywords: ['YNAB alternatives', 'private budget app', 'YNAB replacement 2026', 'offline YNAB alternative'],
    seoDescription: msg`Compare the best privacy-focused YNAB alternatives in 2026: Budgie, Actual Budget, Firefly III, Copilot, Monarch, and Lunch Money, plus migration steps.`,
    relatedArticleSlugs: [
        'mint-shutdown-private-alternative',
        'cloud-budgeting-privacy-risks',
        'open-source-budgeting-transparency',
        'local-first-movement-developers'
    ],
    relatedFeatureSlugs: ['budget-planning', 'sinking-funds', 'recurring-payments-calendar', 'csv-import']
};

/* oxlint-enable lingui/no-unlocalized-strings */
