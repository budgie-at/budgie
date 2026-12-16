import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../../feature/constant/pillar.enum';
import { UseCaseMotifEnum } from '../../../../use-case/enum/use-case-motif.enum';

import type { UseCaseMetadataInterface } from '../../../../use-case/interface/use-case-metadata.interface';

export const COUPLES_USE_CASE_METADATA: UseCaseMetadataInterface = {
    slug: 'couples',
    pillar: PillarEnum.PRIVACY,
    motif: UseCaseMotifEnum.RINGS,
    title: msg`Couples`,
    tagline: msg`Share selected accounts with your partner. You both need an iPhone or iPad signed in to iCloud.`,
    metaTitle: msg`Budget App for Couples: Share Some Accounts — Budgie`,
    metaDescription: msg`Choose which accounts to share with your partner on iPhone and iPad through iCloud. Shared accounts include their history and your partner can edit them.`,
    seoKeywords: [msg`budget app for couples`, msg`shared accounts with partner`, msg`couples money tracker`],
    relatedFeatureSlugs: ['family-sharing', 'account-management', 'icloud-sync', 'budget-planning'],
    publishedAt: '2026-12-16',
    updatedAt: '2026-12-16'
};
