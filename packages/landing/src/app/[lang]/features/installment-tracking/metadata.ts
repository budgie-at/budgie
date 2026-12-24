import { msg } from '@lingui/core/macro';

import { FeatureTierEnum } from '../../../../feature/constant/feature-tier.enum';
import { PillarEnum } from '../../../../feature/constant/pillar.enum';

import type { FeatureRegistryEntryInterface } from '../../../../feature/interface/feature-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */
export const FEATURE_METADATA = {
    slug: 'installment-tracking',
    tier: FeatureTierEnum.POWER,
    pillar: PillarEnum.PLANNING,
    name: msg`Installment Tracking`,
    tagline: msg`Turn a purchase paid in parts into a plan. Budgie attaches each monthly part and shows the next payment on Home.`,
    metaTitle: msg`Installment Tracker for Pay in Parts Purchases`,
    metaDescription: msg`Know what you still owe on things you bought in parts. Turn the purchase into a plan, and Budgie attaches each monthly part and shows the next payment.`,
    seoKeywords: [
        'installment tracker app',
        'pay in parts tracker',
        'buy now pay later tracker',
        'installment payment tracker',
        'track purchases paid in installments'
    ],
    relatedFeatureSlugs: ['debt-tracking', 'monobank-sync', 'privatbank-import', 'recurring-payments-calendar', 'transfer-pair-detection'],
    relatedArticleSlugs: ['pay-in-parts-purchases', 'monobank-expense-tracking', 'track-money-you-lent-and-borrowed'],
    publishedAt: '2026-10-06',
    updatedAt: '2026-12-10'
} satisfies FeatureRegistryEntryInterface;
