import { msg } from '@lingui/core/macro';

import type { ArticleRegistryEntryInterface } from '../../../../blog/interface/article-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */

export const ARTICLE_METADATA: ArticleRegistryEntryInterface = {
    slug: 'on-device-ai-budget-app-explainer',
    date: '2026-05-07',
    dateModified: '2026-12-10',
    author: 'Budgie Team',
    readingTimeMinutes: 7,
    title: msg`On-Device AI in Your Budget App: How It Works`,
    description: msg`Budgie runs category, tag, and transaction suggestions, voice entry, receipt scanning, and script translation on your phone — with zero cloud uploads.`,
    tags: ['on-device-ai', 'privacy', 'offline', 'voice-input', 'ai-categorization'],
    seoKeywords: [
        'on-device AI budget app',
        'private AI expense tracker',
        'offline AI finance app',
        'on-device receipt scanning',
        'offline voice expense entry'
    ],
    seoDescription: msg`See how Budgie runs AI categorization, tag suggestions, offline voice entry, receipt scanning, and script translation locally on your phone with zero cloud.`,
    relatedArticleSlugs: ['cloud-budgeting-privacy-risks', 'local-first-movement-developers', 'apple-pay-shortcuts-instructions'],
    relatedFeatureSlugs: ['ai-auto-categorization', 'voice-transaction-entry', 'receipt-scanning', 'ai-tag-suggestions']
};

/* oxlint-enable lingui/no-unlocalized-strings */
