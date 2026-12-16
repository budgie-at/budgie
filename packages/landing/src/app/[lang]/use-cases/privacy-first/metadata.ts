import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../../feature/constant/pillar.enum';
import { UseCaseMotifEnum } from '../../../../use-case/enum/use-case-motif.enum';

import type { UseCaseMetadataInterface } from '../../../../use-case/interface/use-case-metadata.interface';

export const PRIVACY_FIRST_USE_CASE_METADATA: UseCaseMetadataInterface = {
    slug: 'privacy-first',
    pillar: PillarEnum.PRIVACY,
    motif: UseCaseMotifEnum.SHIELD,
    title: msg`Privacy-first budgeting`,
    tagline: msg`Start without signing up. Choose whether to connect a bank, use iCloud or share accounts.`,
    metaTitle: msg`Private Budget App With No Sign-Up — Budgie`,
    metaDescription: msg`Track expenses without a Budgie account. See what updates automatically, how to turn off iCloud sync and backup, and how to protect your records.`,
    seoKeywords: [msg`private budget app`, msg`budget app without account`, msg`no sign-up expense tracker`],
    relatedFeatureSlugs: ['pin-app-lock', 'screenshot-protection', 'database-backup', 'icloud-sync'],
    publishedAt: '2026-12-16',
    updatedAt: '2026-12-16'
};
