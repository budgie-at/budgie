import { msg } from '@lingui/core/macro';

import type { ArticleRegistryEntryInterface } from '../../../../blog/interface/article-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */

export const ARTICLE_METADATA: ArticleRegistryEntryInterface = {
    slug: 'cloud-budgeting-privacy-risks',
    date: '2025-01-27',
    dateModified: '2026-12-10',
    author: 'Budgie Team',
    readingTimeMinutes: 7,
    title: msg`Cloud Budgeting Privacy Risks & Safer Alternatives`,
    description: msg`How cloud budgeting apps route your transaction history through bank aggregators, and how an offline-first architecture eliminates server-side exposure.`,
    tags: ['privacy', 'security', 'cloud-security', 'data-breaches', 'bank-aggregators', 'financial-privacy', 'fintech'],
    seoKeywords: [
        'cloud budget app privacy',
        'bank data aggregator risks',
        'financial app data breaches',
        'offline-first budgeting privacy'
    ],
    seoDescription: msg`Learn how cloud budgeting apps expose financial data via bank aggregators, insider access, and shutdowns, and how offline-first tools cut those risks.`,
    relatedArticleSlugs: [
        'local-first-movement-developers',
        'ynab-alternatives-privacy',
        'mint-shutdown-private-alternative',
        'open-source-budgeting-transparency'
    ],
    relatedFeatureSlugs: ['monobank-sync', 'eu-bank-sync', 'pin-app-lock', 'screenshot-protection']
};

/* oxlint-enable lingui/no-unlocalized-strings */
