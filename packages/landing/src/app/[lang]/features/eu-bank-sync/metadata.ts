import { msg } from '@lingui/core/macro';

import { FeatureTierEnum } from '../../../../feature/constant/feature-tier.enum';
import { PillarEnum } from '../../../../feature/constant/pillar.enum';

import type { FeatureRegistryEntryInterface } from '../../../../feature/interface/feature-registry-entry.interface';

/* oxlint-disable lingui/no-unlocalized-strings */
export const FEATURE_METADATA = {
    slug: 'eu-bank-sync',
    tier: FeatureTierEnum.HERO,
    pillar: PillarEnum.BANK,
    name: msg`EU Bank Sync`,
    tagline: msg`Sync N26, Trade Republic and other EU banks to your phone through your own Enable Banking application.`,
    metaTitle: msg`EU Bank Sync: N26, Trade Republic — Budgie`,
    metaDescription: msg`Sync N26, Trade Republic and other supported EU banks through your own Enable Banking app. Your transactions bypass Budgie’s servers.`,
    seoKeywords: [
        'N26 expense tracker',
        'Trade Republic budget app',
        'EU bank sync app',
        'connect bank account budgeting app Europe',
        'Enable Banking budget app',
        'Wise budget app'
    ],
    relatedFeatureSlugs: ['monobank-sync', 'binance-sync', 'bank-integration-management', 'bank-resync-window', 'sync-data-repairs'],
    relatedArticleSlugs: ['uah-eur-budget-ukrainians-in-eu', 'erste-george-pdf-statement-import', 'cloud-budgeting-privacy-risks'],
    publishedAt: '2026-11-12',
    updatedAt: '2026-12-16'
} satisfies FeatureRegistryEntryInterface;
