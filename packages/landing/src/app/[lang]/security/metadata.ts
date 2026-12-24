import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../feature/constant/pillar.enum';

import type { PillarHubMetadataInterface } from '../../../feature/interface/pillar-hub-metadata.interface';

export const SECURITY_PILLAR_HUB_METADATA: PillarHubMetadataInterface = {
    slug: 'security',
    pillar: PillarEnum.PRIVACY,
    title: msg`Security`,
    metaTitle: msg`Budget App Security, PIN Lock and Backups — Budgie`,
    metaDescription: msg`Learn how a PIN protects your local database, what notifications can show, how iCloud backups work and when Budgie connects to the internet.`,
    relatedArticleSlugs: [
        'cloud-budgeting-privacy-risks',
        'monobank-api-token',
        'open-source-budgeting-transparency',
        'local-first-movement-developers'
    ],
    publishedAt: '2026-05-07',
    updatedAt: '2026-12-16'
};
