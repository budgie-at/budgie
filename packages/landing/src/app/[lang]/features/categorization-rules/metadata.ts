import { msg } from '@lingui/core/macro';

import { FeatureTierEnum } from '../../../../feature/constant/feature-tier.enum';
import { PillarEnum } from '../../../../feature/constant/pillar.enum';

import type { FeatureRegistryEntryInterface } from '../../../../feature/interface/feature-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */
export const FEATURE_METADATA = {
    slug: 'categorization-rules',
    tier: FeatureTierEnum.CORE,
    pillar: PillarEnum.AI,
    name: msg`Categorization Rules`,
    tagline: msg`If the title contains this and the MCC is that, set the category, add the tag, or make it a transfer.`,
    metaTitle: msg`Transaction Categorization Rules — Budgie`,
    metaDescription: msg`Automate transaction categorization with custom rules matching title, MCC, amount, or account. Auto-tag or convert transfers on every sync.`,
    seoKeywords: [
        'transaction categorization rules',
        'auto categorize transactions',
        'expense tracker rules engine',
        'bank import rules',
        'automatic category assignment'
    ],
    relatedFeatureSlugs: [
        'ai-auto-categorization',
        'mcc-auto-category',
        'uncategorized-transactions',
        'bulk-categorize-transactions',
        'custom-categories',
        'transaction-tags',
        'transaction-long-press-menu',
        'receipt-scanning'
    ],
    relatedArticleSlugs: ['mint-shutdown-private-alternative', 'ynab-alternatives-privacy'],
    publishedAt: '2026-09-02',
    updatedAt: '2026-12-10'
} satisfies FeatureRegistryEntryInterface;
