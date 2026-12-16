import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../../feature/constant/pillar.enum';
import { UseCaseMotifEnum } from '../../../../use-case/enum/use-case-motif.enum';

import type { UseCaseMetadataInterface } from '../../../../use-case/interface/use-case-metadata.interface';

export const FREELANCERS_USE_CASE_METADATA: UseCaseMetadataInterface = {
    slug: 'freelancers',
    pillar: PillarEnum.AI,
    motif: UseCaseMotifEnum.BRIEFCASE,
    title: msg`Freelancers`,
    tagline: msg`Tag work costs, record payments in the currency received and estimate how long your money can cover a monthly shortfall.`,
    metaTitle: msg`Budget App for Freelancers and Irregular Income — Budgie`,
    metaDescription: msg`Irregular income? Tag work costs and estimate how long eligible cash and bank balances cover a shortfall. Savings and Deposit accounts are not counted.`,
    seoKeywords: [msg`budget app for freelancers`, msg`irregular income budgeting`, msg`freelance expense tracker`],
    relatedFeatureSlugs: ['runway', 'transaction-tags', 'tag-analytics', 'multi-currency'],
    publishedAt: '2026-12-16',
    updatedAt: '2026-12-16'
};
