import { msg } from '@lingui/core/macro';

import { FeatureTierEnum } from '../../../../feature/constant/feature-tier.enum';
import { PillarEnum } from '../../../../feature/constant/pillar.enum';

import type { FeatureRegistryEntryInterface } from '../../../../feature/interface/feature-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */
export const FEATURE_METADATA = {
    slug: 'holding-price-history',
    tier: FeatureTierEnum.NICHE,
    pillar: PillarEnum.BANK,
    name: msg`Holding Price Charts`,
    tagline: msg`Open any stock, ETF or crypto holding to see its price over a week, a month, three months or a year.`,
    metaTitle: msg`Stock, ETF and Crypto Price Charts — Budgie`,
    metaDescription: msg`Open any holding to see its price over a week, a month, 3 months or a year, next to your position, cost and return. Prices are stored on your phone.`,
    seoKeywords: [
        'stock price chart app',
        'portfolio price history',
        'etf price history tracker',
        'crypto price chart offline',
        'holding price chart',
        'price history with my position'
    ],
    relatedFeatureSlugs: ['stock-etf-tracking', 'stock-split-adjustment', 'crypto-investment-tracking', 'net-worth-tracker'],
    relatedArticleSlugs: [],
    publishedAt: '2026-12-08',
    updatedAt: '2026-12-08'
} satisfies FeatureRegistryEntryInterface;
