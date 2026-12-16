import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../../feature/constant/pillar.enum';
import { UseCaseMotifEnum } from '../../../../use-case/enum/use-case-motif.enum';

import type { UseCaseMetadataInterface } from '../../../../use-case/interface/use-case-metadata.interface';

export const PERSONAL_FINANCES_USE_CASE_METADATA: UseCaseMetadataInterface = {
    slug: 'personal-finances',
    pillar: PillarEnum.PLANNING,
    motif: UseCaseMotifEnum.LEDGER,
    title: msg`Personal finances`,
    tagline: msg`Cash, cards and the uncategorized pile, sorted in a simple weekly routine.`,
    metaTitle: msg`Personal Budget App for Everyday Spending — Budgie`,
    metaDescription: msg`Track cash and card spending in one place, clear uncategorized payments in groups and set monthly limits. No sign-up, works offline, free.`,
    seoKeywords: [msg`personal budget app`, msg`everyday expense tracker`, msg`cash spending tracker`],
    relatedFeatureSlugs: ['expense-tracking', 'bulk-categorize-transactions', 'budget-planning', 'spending-analytics'],
    publishedAt: '2026-12-16',
    updatedAt: '2026-12-16'
};
