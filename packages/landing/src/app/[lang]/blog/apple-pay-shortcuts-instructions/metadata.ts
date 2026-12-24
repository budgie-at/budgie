import { msg } from '@lingui/core/macro';

import type { ArticleRegistryEntryInterface } from '../../../../blog/interface/article-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */

export const ARTICLE_METADATA: ArticleRegistryEntryInterface = {
    slug: 'apple-pay-shortcuts-instructions',
    date: '2026-08-13',
    dateModified: '2026-12-10',
    author: 'Budgie Team',
    image: '/images/apple-pay-shortcuts-instructions/apple-pay-capture-settings-screen.png',
    readingTimeMinutes: 6,
    title: msg`Apple Pay Expense Capture with iOS Shortcuts`,
    description: msg`Set up one iOS Shortcuts automation so eligible Apple Pay taps arrive in Budgie for review — privately, offline, and paired with categorization rules.`,
    tags: ['apple-pay', 'shortcuts', 'ios', 'automation', 'expense-tracking'],
    seoKeywords: [
        'Apple Pay Shortcuts Budgie',
        'Apple Pay expense tracking shortcut',
        'Budgie Apple Pay capture setup',
        'iOS Shortcuts expense tracker'
    ],
    seoDescription: msg`Set up Budgie Apple Pay capture with one iOS Shortcuts automation, test your first tap, pair rules and receipt scans, and review platform limits.`,
    relatedArticleSlugs: ['on-device-ai-budget-app-explainer', 'cloud-budgeting-privacy-risks', 'monobank-expense-tracking'],
    relatedFeatureSlugs: ['expense-tracking', 'categorization-rules', 'receipt-scanning', 'siri-budget-questions']
};

/* oxlint-enable lingui/no-unlocalized-strings */
