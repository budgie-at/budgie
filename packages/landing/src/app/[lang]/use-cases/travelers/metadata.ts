import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../../feature/constant/pillar.enum';
import { UseCaseMotifEnum } from '../../../../use-case/enum/use-case-motif.enum';

import type { UseCaseMetadataInterface } from '../../../../use-case/interface/use-case-metadata.interface';

export const TRAVELERS_USE_CASE_METADATA: UseCaseMetadataInterface = {
    slug: 'travelers',
    pillar: PillarEnum.PRIVACY,
    motif: UseCaseMotifEnum.SUITCASE,
    title: msg`Travelers`,
    tagline: msg`Log purchases offline and use a trip tag to keep travel costs separate from everyday spending.`,
    metaTitle: msg`Travel Expense Tracker That Works Offline — Budgie`,
    metaDescription: msg`Track travel expenses offline, from cash purchases to card payments. Set a trip budget that counts only tagged expenses within your chosen dates.`,
    seoKeywords: [msg`travel expense tracker`, msg`offline trip budget`, msg`holiday spending tracker`],
    relatedFeatureSlugs: ['transaction-tags', 'budget-planning', 'multi-currency', 'expense-tracking'],
    publishedAt: '2026-12-16',
    updatedAt: '2026-12-16'
};
