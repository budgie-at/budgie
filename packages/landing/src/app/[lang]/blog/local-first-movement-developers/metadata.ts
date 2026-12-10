import { msg } from '@lingui/core/macro';

import type { ArticleRegistryEntryInterface } from '../../../../blog/interface/article-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */

export const ARTICLE_METADATA: ArticleRegistryEntryInterface = {
    slug: 'local-first-movement-developers',
    date: '2025-01-29',
    dateModified: '2026-12-10',
    author: 'Budgie Team',
    readingTimeMinutes: 6,
    title: msg`Local-First Apps: Why Developers Build Offline`,
    description: msg`How local-first engineering, CRDTs, and user-owned sync turn fragile cloud apps into instant, offline-capable tools where users keep full custody.`,
    tags: ['local-first', 'offline-first', 'CRDTs', 'sync-engines', 'software-architecture', 'privacy', 'developers'],
    seoKeywords: ['local-first software', 'CRDTs', 'offline-first architecture', 'sync engines', 'local-first finance app'],
    seoDescription: msg`Discover why developers adopt local-first software, CRDTs, and device-owned sync engines to build faster, private personal finance and productivity apps.`,
    relatedArticleSlugs: [
        'cloud-budgeting-privacy-risks',
        'open-source-budgeting-transparency',
        'ynab-alternatives-privacy',
        'on-device-ai-budget-app-explainer'
    ],
    relatedFeatureSlugs: ['icloud-sync', 'database-backup', 'data-export', 'family-sharing']
};

/* oxlint-enable lingui/no-unlocalized-strings */
