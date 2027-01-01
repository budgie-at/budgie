import { msg } from '@lingui/core/macro';

import { FeatureTierEnum } from '../../../../feature/constant/feature-tier.enum';
import { PillarEnum } from '../../../../feature/constant/pillar.enum';

import type { FeatureRegistryEntryInterface } from '../../../../feature/interface/feature-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */
export const FEATURE_METADATA = {
    slug: 'voice-transaction-entry',
    tier: FeatureTierEnum.HERO,
    pillar: PillarEnum.AI,
    name: msg`Voice Transaction Entry`,
    tagline: msg`Speak it. Budgie logs it. Speech is transcribed on your phone. The audio never leaves it.`,
    metaTitle: msg`Voice-to-Expense, On-Device — Budgie`,
    metaDescription: msg`Say "twelve for coffee, forty for the taxi, and eight euros for parking" and Budgie logs all three as a reviewable batch. The audio never leaves your phone.`,
    seoKeywords: [
        'voice expense tracker',
        'voice budget app',
        'speech-to-text expenses',
        'voice transaction logging',
        'offline voice entry',
        'multi-transaction voice entry'
    ],
    relatedFeatureSlugs: [
        'ai-auto-categorization',
        'expense-tracking',
        'ai-category-translation',
        'receipt-scanning',
        'siri-budget-questions',
        'multi-language-app'
    ],
    relatedArticleSlugs: ['on-device-ai-budget-app-explainer', 'apple-pay-shortcuts-instructions', 'cloud-budgeting-privacy-risks'],
    publishedAt: '2026-01-22',
    updatedAt: '2026-12-10'
} satisfies FeatureRegistryEntryInterface;
