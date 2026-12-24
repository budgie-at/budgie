import { msg } from '@lingui/core/macro';

import { FeatureTierEnum } from '../../../../feature/constant/feature-tier.enum';
import { PillarEnum } from '../../../../feature/constant/pillar.enum';

import type { FeatureRegistryEntryInterface } from '../../../../feature/interface/feature-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */
export const FEATURE_METADATA = {
    slug: 'date-filter-presets',
    tier: FeatureTierEnum.CORE,
    pillar: PillarEnum.PLANNING,
    name: msg`Date Filter Presets`,
    tagline: msg`Seven presets, a Monday-to-Sunday week for This Week and Last Week, custom range fallback, and an amount range beside them.`,
    metaTitle: msg`Date Filter Presets — Budgie`,
    metaDescription: msg`Filter transactions by date with 7 quick presets from Today to All Time, custom ranges, and From/To amount filters across every list.`,
    seoKeywords: [
        'filter transactions by date',
        'date range expense tracker',
        'budget app date filter',
        'monthly view expense app',
        'filter transactions by amount'
    ],
    relatedFeatureSlugs: [
        'spending-analytics',
        'uncategorized-transactions',
        'recurring-payments-calendar',
        'tag-analytics',
        'mcc-auto-category'
    ],
    relatedArticleSlugs: ['ynab-alternatives-privacy', 'mint-shutdown-private-alternative'],
    publishedAt: '2026-05-02',
    updatedAt: '2026-12-10'
} satisfies FeatureRegistryEntryInterface;
