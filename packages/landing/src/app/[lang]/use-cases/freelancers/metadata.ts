import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../../feature/constant/pillar.enum';
import { UseCaseMotifEnum } from '../../../../use-case/enum/use-case-motif.enum';

import type { UseCaseMetadataInterface } from '../../../../use-case/interface/use-case-metadata.interface';

export const FREELANCERS_USE_CASE_METADATA: UseCaseMetadataInterface = {
    slug: 'freelancers',
    pillar: PillarEnum.AI,
    motif: UseCaseMotifEnum.BRIEFCASE,
    title: msg`Freelancers`,
    tagline: msg`Tag work costs, record each payment in the currency you received and estimate how long savings last.`,
    metaTitle: msg`Budget App for Freelancers and Irregular Income — Budgie`,
    metaDescription: msg`Budget on irregular income. Tag work costs, record each payment in the currency you received and see an estimated runway for quiet months. No tax advice.`,
    seoKeywords: [msg`budget app for freelancers`, msg`irregular income budgeting`, msg`freelance expense tracker`],
    relatedFeatureSlugs: ['runway', 'transaction-tags', 'tag-analytics', 'multi-currency'],
    publishedAt: '2026-12-16',
    updatedAt: '2026-12-16'
};
