import { msg } from '@lingui/core/macro';

import { FeatureTierEnum } from '../../../../feature/constant/feature-tier.enum';
import { PillarEnum } from '../../../../feature/constant/pillar.enum';

import type { FeatureRegistryEntryInterface } from '../../../../feature/interface/feature-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */
export const FEATURE_METADATA = {
    slug: 'ai-category-translation',
    tier: FeatureTierEnum.POWER,
    pillar: PillarEnum.AI,
    name: msg`Category & Tag Translation`,
    tagline: msg`Category and tag names in non-Latin scripts, such as Cyrillic, get an English form and search keywords — on your phone.`,
    metaTitle: msg`Category & Tag Translation, On-Device — Budgie`,
    metaDescription: msg`Category and tag names in other scripts get an English form and keywords, so search matches either. Runs on your phone.`,
    seoKeywords: ['category translation budget app', 'translate expense categories', 'multilingual expense categories'],
    relatedFeatureSlugs: ['spending-analytics', 'voice-transaction-entry', 'multi-language-app'],
    relatedArticleSlugs: ['on-device-ai-budget-app-explainer', 'cloud-budgeting-privacy-risks'],
    publishedAt: '2026-02-07',
    updatedAt: '2026-12-10'
} satisfies FeatureRegistryEntryInterface;
