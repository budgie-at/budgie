import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../feature/constant/pillar.enum';

import type { PillarHubMetadataInterface } from '../../../feature/interface/pillar-hub-metadata.interface';

export const PRIVACY_PILLAR_HUB_METADATA: PillarHubMetadataInterface = {
    slug: 'privacy',
    pillar: PillarEnum.PRIVACY,
    title: msg`Private Expense Tracker — On Your Device`,
    metaTitle: msg`Private Expense Tracker — On-Device — Budgie`,
    metaDescription: msg`Private expense tracker with PIN-encrypted local storage, no account, a biometric lock, optional screen protection, and iCloud sync on iOS.`,
    relatedArticleSlugs: [
        'cloud-budgeting-privacy-risks',
        'ynab-alternatives-privacy',
        'mint-shutdown-private-alternative',
        'open-source-budgeting-transparency'
    ],
    publishedAt: '2026-05-07',
    updatedAt: '2026-12-16'
};
