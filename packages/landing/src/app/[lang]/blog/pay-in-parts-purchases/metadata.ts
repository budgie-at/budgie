import { msg } from '@lingui/core/macro';

import type { ArticleRegistryEntryInterface } from '../../../../blog/interface/article-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */

export const ARTICLE_METADATA: ArticleRegistryEntryInterface = {
    slug: 'pay-in-parts-purchases',
    date: '2026-10-14',
    dateModified: '2026-12-10',
    author: 'Budgie Team',
    readingTimeMinutes: 6,
    title: msg`Pay in Parts: Track Bank Installment Plans`,
    description: msg`Turn a Monobank or PrivatBank pay-in-parts purchase into a Budgie plan once, match monthly parts automatically, and keep your monthly budget honest.`,
    tags: ['installments', 'monobank', 'privatbank', 'how-to'],
    seoKeywords: [
        'облік покупок частинами',
        'покупка частинами монобанк облік',
        'оплата частинами приватбанк як відстежувати',
        'pay in parts tracker',
        'installment purchase tracking app'
    ],
    seoDescription: msg`Track Monobank and PrivatBank pay-in-parts purchases in Budgie: convert the first payment into a plan, match monthly parts, and avoid double-counting.`,
    relatedArticleSlugs: ['monobank-expense-tracking', 'track-money-you-lent-and-borrowed', 'privat24-statement-excel-import'],
    relatedFeatureSlugs: ['installment-tracking', 'monobank-sync', 'budget-planning', 'net-worth-tracker']
};

/* oxlint-enable lingui/no-unlocalized-strings */
