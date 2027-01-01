import { msg } from '@lingui/core/macro';

import { FeatureTierEnum } from '../../../../feature/constant/feature-tier.enum';
import { PillarEnum } from '../../../../feature/constant/pillar.enum';

import type { FeatureRegistryEntryInterface } from '../../../../feature/interface/feature-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */
export const FEATURE_METADATA = {
    slug: 'stock-split-adjustment',
    tier: FeatureTierEnum.NICHE,
    pillar: PillarEnum.BANK,
    name: msg`Automatic Stock Splits`,
    tagline: msg`When a stock or ETF splits, Budgie updates your share count, average cost and return.`,
    metaTitle: msg`Automatic Stock Split Adjustment — Budgie`,
    metaDescription: msg`Budgie adjusts your share count, average cost and return when a stock or ETF splits, forward or reverse. Nothing to enter, no false loss, no broker link.`,
    seoKeywords: [
        'stock split tracker',
        'stock split portfolio adjustment',
        'reverse stock split tracker',
        'average cost after stock split',
        'portfolio tracker stock splits',
        'etf split share count'
    ],
    relatedFeatureSlugs: ['stock-etf-tracking', 'holding-price-history', 'net-worth-tracker', 'icloud-sync', 'passive-income-tracking'],
    relatedArticleSlugs: ['historical-exchange-rates-budget-analytics', 'cloud-budgeting-privacy-risks'],
    publishedAt: '2026-12-08',
    updatedAt: '2026-12-10'
} satisfies FeatureRegistryEntryInterface;
