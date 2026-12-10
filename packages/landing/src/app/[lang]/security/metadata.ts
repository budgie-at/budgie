import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../feature/constant/pillar.enum';

import type { PillarHubMetadataInterface } from '../../../feature/interface/pillar-hub-metadata.interface';

export const SECURITY_PILLAR_HUB_METADATA: PillarHubMetadataInterface = {
    slug: 'security',
    pillar: PillarEnum.PRIVACY,
    title: msg`Encrypted Budget App — Lock Down Your Financial Data`,
    metaTitle: msg`Encrypted Budget App — Biometric Lock — Budgie`,
    metaDescription: msg`Protect your finances with PIN-encrypted on-device storage, Face ID and fingerprint lock, screenshot blur, and encrypted iCloud backups — no Budgie server.`,
    seoKeywords: [
        msg`encrypted budget app`,
        msg`secure expense tracker`,
        msg`biometric finance app`,
        msg`PIN lock budget app`,
        msg`encrypted finance app`
    ],
    relatedArticleSlugs: [
        'cloud-budgeting-privacy-risks',
        'monobank-api-token',
        'open-source-budgeting-transparency',
        'local-first-movement-developers'
    ],
    publishedAt: '2026-05-07',
    updatedAt: '2026-12-10'
};
