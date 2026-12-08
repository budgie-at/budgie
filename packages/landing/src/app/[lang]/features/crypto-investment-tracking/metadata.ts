import { msg } from '@lingui/core/macro';

import { FeatureTierEnum } from '../../../../feature/constant/feature-tier.enum';
import { PillarEnum } from '../../../../feature/constant/pillar.enum';

import type { FeatureRegistryEntryInterface } from '../../../../feature/interface/feature-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */
export const FEATURE_METADATA = {
    slug: 'crypto-investment-tracking',
    tier: FeatureTierEnum.NICHE,
    pillar: PillarEnum.BANK,
    name: msg`Crypto Holdings`,
    tagline: msg`Two hundred crypto assets in one dashboard, alongside your bank accounts.`,
    metaTitle: msg`Crypto Portfolio Tracking — Budgie`,
    metaDescription: msg`Track Bitcoin, Ethereum, and 200 crypto assets alongside your bank accounts in one net-worth view. The largest come with a year of daily price history.`,
    seoKeywords: [
        'crypto portfolio tracker app',
        'crypto + bank tracker',
        'bitcoin portfolio tracker app',
        'crypto net worth tracker',
        'crypto price history app',
        'offline crypto chart',
        'coin price sparkline'
    ],
    relatedFeatureSlugs: [
        'binance-sync',
        'stock-etf-tracking',
        'passive-income-tracking',
        'net-worth-tracker',
        'account-management',
        'multi-currency',
        'holding-price-history'
    ],
    relatedArticleSlugs: ['ynab-alternatives-privacy', 'historical-exchange-rates-budget-analytics'],
    publishedAt: '2025-11-17',
    updatedAt: '2026-12-08'
} satisfies FeatureRegistryEntryInterface;
