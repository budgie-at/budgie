import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../feature/constant/pillar.enum';

import type { PillarHubMetadataInterface } from '../../../feature/interface/pillar-hub-metadata.interface';

export const USE_CASES_HUB_METADATA: PillarHubMetadataInterface = {
    slug: 'use-cases',
    pillar: PillarEnum.PLANNING,
    title: msg`Use cases`,
    metaTitle: msg`Practical Budgeting and Expense Tracking Guides`,
    metaDescription: msg`Learn how to track spending, plan a family budget, review subscriptions and record loan repayments with ten practical guides to Budgie.`,
    seoKeywords: [msg`budget app use cases`, msg`how to budget`, msg`expense tracker for families`],
    relatedArticleSlugs: ['ynab-alternatives-privacy', 'cloud-budgeting-privacy-risks', 'mint-shutdown-private-alternative'],
    publishedAt: '2026-12-16',
    updatedAt: '2026-12-16'
};
