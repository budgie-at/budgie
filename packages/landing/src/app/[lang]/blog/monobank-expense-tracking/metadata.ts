import { msg } from '@lingui/core/macro';

import type { ArticleRegistryEntryInterface } from '../../../../blog/interface/article-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */

export const ARTICLE_METADATA: ArticleRegistryEntryInterface = {
    slug: 'monobank-expense-tracking',
    date: '2026-10-14',
    dateModified: '2026-12-10',
    author: 'Budgie Team',
    readingTimeMinutes: 7,
    title: msg`Monobank Expense Tracking & Auto-Budgeting`,
    description: msg`Turn synced Monobank cards and jars into an automated budget: MCC auto-categorization, custom rules, Pay in Parts plans, cashback, and UAH+EUR reports.`,
    tags: ['monobank', 'bank-sync', 'budgeting', 'how-to'],
    seoKeywords: [
        'облік витрат monobank',
        'автоматичний облік витрат монобанк',
        'трекер витрат для монобанку',
        'monobank expense tracker',
        'track monobank spending'
    ],
    seoDescription: msg`Automate Monobank budgeting in Budgie with merchant-code categories, custom rules, jar transfer merging, Pay in Parts tracking, and UAH+EUR analytics.`,
    relatedArticleSlugs: [
        'monobank-api-token',
        'pay-in-parts-purchases',
        'uah-eur-budget-ukrainians-in-eu',
        'privat24-statement-excel-import'
    ],
    relatedFeatureSlugs: ['monobank-sync', 'mcc-auto-category', 'categorization-rules', 'installment-tracking']
};

/* oxlint-enable lingui/no-unlocalized-strings */
