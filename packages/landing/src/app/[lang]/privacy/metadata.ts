import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../feature/constant/pillar.enum';

import type { PillarHubMetadataInterface } from '../../../feature/interface/pillar-hub-metadata.interface';

export const PRIVACY_PILLAR_HUB_METADATA: PillarHubMetadataInterface = {
    slug: 'privacy',
    pillar: PillarEnum.PRIVACY,
    title: msg`Private Expense Tracker — On Your Device`,
    metaTitle: msg`Private Expense Tracker — On-Device — Budgie`,
    metaDescription: msg`Private expense tracker with PIN-encrypted local storage, no account, no Budgie server, biometric lock, screenshot blur, and encrypted iCloud sync.`,
    seoKeywords: [
        msg`private expense tracker`,
        msg`no account budget app`,
        msg`no telemetry finance app`,
        msg`on-device expense tracker`,
        msg`no cloud budget app`,
        msg`private alternative cloud budget app`,
        msg`budget app without bank login`
    ],
    relatedArticleSlugs: [
        'cloud-budgeting-privacy-risks',
        'ynab-alternatives-privacy',
        'mint-shutdown-private-alternative',
        'open-source-budgeting-transparency'
    ],
    publishedAt: '2026-05-07',
    updatedAt: '2026-12-10'
};
