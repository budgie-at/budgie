import { msg } from '@lingui/core/macro';

import { FeatureTierEnum } from '../../../../feature/constant/feature-tier.enum';
import { PillarEnum } from '../../../../feature/constant/pillar.enum';

import type { FeatureRegistryEntryInterface } from '../../../../feature/interface/feature-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */
export const FEATURE_METADATA = {
    slug: 'pin-app-lock',
    tier: FeatureTierEnum.CORE,
    pillar: PillarEnum.PRIVACY,
    name: msg`PIN App Lock`,
    tagline: msg`A 4-digit PIN guards the app, with a growing wait after wrong tries and optional fingerprint or face unlock.`,
    metaTitle: msg`PIN Lock Finance App — Private Expense Tracker — Budgie`,
    metaDescription: msg`Protect your finances with a 4-digit PIN lock, progressive lockout after wrong attempts, and optional biometric unlock—no cloud account needed.`,
    seoKeywords: ['PIN lock finance app', 'finance app lock', 'budget app PIN', 'PIN-protected expense tracker', 'finance app screen lock'],
    relatedFeatureSlugs: [
        'biometric-authentication',
        'screenshot-protection',
        'expense-tracking',
        'database-backup',
        'dark-mode',
        'siri-budget-questions'
    ],
    relatedArticleSlugs: ['cloud-budgeting-privacy-risks', 'local-first-movement-developers'],
    publishedAt: '2025-12-18',
    updatedAt: '2026-12-10'
} satisfies FeatureRegistryEntryInterface;
