import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../feature/constant/pillar.enum';

import type { PillarHubMetadataInterface } from '../../../feature/interface/pillar-hub-metadata.interface';

export const OPEN_SOURCE_PILLAR_HUB_METADATA: PillarHubMetadataInterface = {
    slug: 'open-source',
    pillar: PillarEnum.PRIVACY,
    title: msg`Source-Available Personal Finance — Transparent by Design`,
    metaTitle: msg`Source-Available Personal Finance App — Budgie`,
    metaDescription: msg`Budgie is a source-available expense tracker on GitHub. Audit the code, verify privacy claims, build from source, and own your financial data with no lock-in.`,
    seoKeywords: [
        msg`source available personal finance`,
        msg`public source budget app`,
        msg`auditable expense tracker`,
        msg`transparent finance app`,
        msg`auditable budget app`,
        msg`source available mobile budget app`
    ],
    relatedArticleSlugs: [
        'open-source-budgeting-transparency',
        'local-first-movement-developers',
        'ynab-alternatives-privacy',
        'cloud-budgeting-privacy-risks'
    ],
    publishedAt: '2026-05-07',
    updatedAt: '2026-12-10'
};
