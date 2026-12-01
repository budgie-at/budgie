import { msg } from '@lingui/core/macro';

import { FeatureTierEnum } from '../../../../feature/constant/feature-tier.enum';
import { PillarEnum } from '../../../../feature/constant/pillar.enum';

import type { FeatureRegistryEntryInterface } from '../../../../feature/interface/feature-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */
export const FEATURE_METADATA = {
    slug: 'refund-matching',
    tier: FeatureTierEnum.POWER,
    pillar: PillarEnum.BANK,
    name: msg`Automatic Refund Matching`,
    tagline: msg`Budgie pairs each merchant refund with the purchase it reverses, so refunds stop counting as income and spending stays net.`,
    metaTitle: msg`Automatic Refund Matching — Budgie`,
    metaDescription: msg`Budgie pairs bank refunds with the original expense automatically, supports partial refunds and fee refunds, and nets them out of spending and budgets.`,
    seoKeywords: [
        'automatic refund matching',
        'refund tracking',
        'match refund to expense',
        'refund counted as income',
        'partial refund budget',
        'budget app refunds'
    ],
    relatedFeatureSlugs: [
        'transfer-pair-detection',
        'spending-analytics',
        'budget-planning',
        'bank-fee-tracking',
        'transaction-long-press-menu'
    ],
    relatedArticleSlugs: ['cloud-budgeting-privacy-risks'],
    publishedAt: '2026-12-01',
    updatedAt: '2026-12-01'
} satisfies FeatureRegistryEntryInterface;
