import { msg } from '@lingui/core/macro';

import { FeatureTierEnum } from '../../../../feature/constant/feature-tier.enum';
import { PillarEnum } from '../../../../feature/constant/pillar.enum';

import type { FeatureRegistryEntryInterface } from '../../../../feature/interface/feature-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */
export const FEATURE_METADATA = {
    slug: 'screenshot-protection',
    tier: FeatureTierEnum.NICHE,
    pillar: PillarEnum.PRIVACY,
    name: msg`Screenshot Protection`,
    tagline: msg`One optional switch asks your phone to block screen capture and hides many amounts when you switch apps. Some details stay visible.`,
    metaTitle: msg`Screenshot Protection — Budgie`,
    metaDescription: msg`One optional switch asks your phone to block screen capture and hides many amounts when you switch apps. Some details stay visible. Off by default.`,
    seoKeywords: [
        'hide bank balance screenshot',
        'screenshot protection finance app',
        'app switcher privacy',
        'private balance app',
        'no-screenshot finance app'
    ],
    relatedFeatureSlugs: ['pin-app-lock', 'biometric-authentication', 'database-backup', 'expense-tracking', 'dark-mode'],
    relatedArticleSlugs: ['cloud-budgeting-privacy-risks', 'local-first-movement-developers'],
    publishedAt: '2025-12-23',
    updatedAt: '2026-12-16'
} satisfies FeatureRegistryEntryInterface;
