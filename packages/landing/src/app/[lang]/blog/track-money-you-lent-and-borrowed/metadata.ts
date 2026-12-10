import { msg } from '@lingui/core/macro';

import type { ArticleRegistryEntryInterface } from '../../../../blog/interface/article-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */

export const ARTICLE_METADATA: ArticleRegistryEntryInterface = {
    slug: 'track-money-you-lent-and-borrowed',
    date: '2026-10-14',
    dateModified: '2026-12-10',
    author: 'Budgie Team',
    readingTimeMinutes: 7,
    title: msg`Who Owes Me? Track Money You Lent and Borrowed`,
    description: msg`Track money you lent, money you borrowed, partial repayments, and split group expenses in Budgie — keeping loans separate from everyday spending and net worth accurate.`,
    tags: ['debts', 'lending', 'how-to'],
    seoKeywords: [
        'who owes me app',
        'track money lent to friends',
        'debt tracker app',
        'облік боргів',
        'як вести облік боргів',
        'додаток для обліку боргів'
    ],
    seoDescription: msg`Track money you lent and borrowed in Budgie: record partial repayments, handle split bills, keep spending charts clean, and reflect balances in net worth.`,
    relatedArticleSlugs: ['pay-in-parts-purchases', 'monobank-expense-tracking', 'uah-eur-budget-ukrainians-in-eu'],
    relatedFeatureSlugs: ['debt-tracking', 'split-transactions', 'net-worth-tracker', 'family-sharing']
};

/* oxlint-enable lingui/no-unlocalized-strings */
