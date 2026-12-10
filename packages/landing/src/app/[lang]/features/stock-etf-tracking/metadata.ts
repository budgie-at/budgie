import { msg } from '@lingui/core/macro';

import { FeatureTierEnum } from '../../../../feature/constant/feature-tier.enum';
import { PillarEnum } from '../../../../feature/constant/pillar.enum';

import type { FeatureRegistryEntryInterface } from '../../../../feature/interface/feature-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */
export const FEATURE_METADATA = {
    slug: 'stock-etf-tracking',
    tier: FeatureTierEnum.POWER,
    pillar: PillarEnum.BANK,
    name: msg`Stock and ETF Tracking`,
    tagline: msg`Add a brokerage, record your buys and sells, and see the return next to your bank accounts.`,
    metaTitle: msg`Stock and ETF Tracker — Budgie`,
    metaDescription: msg`Track stocks and ETFs in a manual brokerage alongside bank accounts. Search by ticker or ISIN, log trades with fees, and view base returns.`,
    seoKeywords: [
        'stock portfolio tracker app',
        'etf tracker app',
        'track stocks and bank accounts',
        'brokerage tracker without linking',
        'manual portfolio tracker',
        'realized return tracker',
        'stocks in net worth'
    ],
    relatedFeatureSlugs: [
        'stock-split-adjustment',
        'holding-price-history',
        'crypto-investment-tracking',
        'net-worth-tracker',
        'passive-income-tracking',
        'multi-currency',
        'inzhur-fund-tracking'
    ],
    relatedArticleSlugs: ['historical-exchange-rates-budget-analytics', 'cloud-budgeting-privacy-risks'],
    publishedAt: '2026-12-01',
    updatedAt: '2026-12-10'
} satisfies FeatureRegistryEntryInterface;
