import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../feature/constant/pillar.enum';

import type { PillarHubMetadataInterface } from '../../../feature/interface/pillar-hub-metadata.interface';

export const OFFLINE_FIRST_PILLAR_HUB_METADATA: PillarHubMetadataInterface = {
    slug: 'offline-first',
    pillar: PillarEnum.PRIVACY,
    title: msg`Offline Budget App — Track Expenses Without Internet`,
    metaTitle: msg`Offline Budget App — Works Without Internet — Budgie`,
    metaDescription: msg`Offline-first budget app for iOS and Android. Log expenses, check analytics, and import bank statements with no internet — your ledger lives on your device.`,
    seoKeywords: [
        msg`offline budget app`,
        msg`offline expense tracker`,
        msg`no internet budget app`,
        msg`budget app without wifi`,
        msg`local expense tracker`,
        msg`offline expense tracker app`
    ],
    relatedArticleSlugs: [
        'local-first-movement-developers',
        'cloud-budgeting-privacy-risks',
        'mint-shutdown-private-alternative',
        'historical-exchange-rates-budget-analytics'
    ],
    publishedAt: '2026-05-07',
    updatedAt: '2026-12-16'
};
