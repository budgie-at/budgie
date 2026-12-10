import { msg } from '@lingui/core/macro';

import { FeatureTierEnum } from '../../../../feature/constant/feature-tier.enum';
import { PillarEnum } from '../../../../feature/constant/pillar.enum';

import type { FeatureRegistryEntryInterface } from '../../../../feature/interface/feature-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */
export const FEATURE_METADATA = {
    slug: 'passive-income-tracking',
    tier: FeatureTierEnum.POWER,
    pillar: PillarEnum.PLANNING,
    name: msg`Passive Income Tracking`,
    tagline: msg`Staking rewards, dividends and interest, tagged on their own, with crypto yield and deposit interest kept out of your budget income.`,
    metaTitle: msg`Passive Income Tracking — Budgie`,
    metaDescription: msg`Track staking rewards, dividends, and bank interest in one passive income tracker. Auto-tag payouts and keep yield separate from budget income.`,
    seoKeywords: [
        'passive income tracker',
        'track staking rewards',
        'dividend tracker app',
        'track bank interest',
        'binance earn income tracker',
        'deposit interest tracker'
    ],
    relatedFeatureSlugs: [
        'deposit-tracking',
        'binance-sync',
        'inzhur-fund-tracking',
        'stock-etf-tracking',
        'net-worth-tracker',
        'budget-planning'
    ],
    relatedArticleSlugs: ['historical-exchange-rates-budget-analytics', 'cloud-budgeting-privacy-risks'],
    publishedAt: '2026-12-01',
    updatedAt: '2026-12-10'
} satisfies FeatureRegistryEntryInterface;
