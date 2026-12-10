import { msg } from '@lingui/core/macro';

import type { ArticleRegistryEntryInterface } from '../../../../blog/interface/article-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */

export const ARTICLE_METADATA: ArticleRegistryEntryInterface = {
    slug: 'open-source-budgeting-transparency',
    date: '2025-02-12',
    dateModified: '2026-12-10',
    author: 'Budgie Team',
    readingTimeMinutes: 7,
    title: msg`Source-Available Budgeting & Verifiable Privacy`,
    description: msg`Why closed-source finance apps ask for blind trust, how to evaluate public repositories, and how source-available licensing protects user verification.`,
    tags: ['source-available', 'transparency', 'security', 'privacy', 'community'],
    seoKeywords: ['source available budget app', 'transparent finance app', 'public source security', 'audit budgeting app'],
    seoDescription: msg`Why inspectable source code matters for budgeting apps, how non-developers can audit finance tools, and why Budgie chose the O'Saasy source-available license.`,
    relatedArticleSlugs: [
        'local-first-movement-developers',
        'cloud-budgeting-privacy-risks',
        'ynab-alternatives-privacy',
        'on-device-ai-budget-app-explainer'
    ],
    relatedFeatureSlugs: ['pin-app-lock', 'biometric-authentication', 'screenshot-protection', 'data-export']
};

/* oxlint-enable lingui/no-unlocalized-strings */
