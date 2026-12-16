import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../../feature/constant/pillar.enum';
import { UseCaseMotifEnum } from '../../../../use-case/enum/use-case-motif.enum';

import type { UseCaseMetadataInterface } from '../../../../use-case/interface/use-case-metadata.interface';

export const FAMILIES_USE_CASE_METADATA: UseCaseMetadataInterface = {
    slug: 'families',
    pillar: PillarEnum.PLANNING,
    motif: UseCaseMotifEnum.HOUSE,
    title: msg`Families`,
    tagline: msg`A grocery limit for the month and set-asides for the bills that come once a year.`,
    metaTitle: msg`Family Budget App for Groceries and Bills — Budgie`,
    metaDescription: msg`Plan family spending with category limits and set-asides for annual bills. Sharing a budget needs an iPhone or iPad with iCloud for each person.`,
    seoKeywords: [msg`family budget app`, msg`grocery budget`, msg`annual bills planner`],
    relatedFeatureSlugs: ['budget-planning', 'sinking-funds', 'family-sharing', 'spending-analytics'],
    publishedAt: '2026-12-16',
    updatedAt: '2026-12-16'
};
