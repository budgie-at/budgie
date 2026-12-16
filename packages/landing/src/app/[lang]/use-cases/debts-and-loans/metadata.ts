import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../../feature/constant/pillar.enum';
import { UseCaseMotifEnum } from '../../../../use-case/enum/use-case-motif.enum';

import type { UseCaseMetadataInterface } from '../../../../use-case/interface/use-case-metadata.interface';

export const DEBTS_AND_LOANS_USE_CASE_METADATA: UseCaseMetadataInterface = {
    slug: 'debts-and-loans',
    pillar: PillarEnum.BANK,
    motif: UseCaseMotifEnum.RETURN,
    title: msg`Debts and loans`,
    tagline: msg`Record what you lend or borrow and see the balance after each repayment.`,
    metaTitle: msg`Debt and IOU Tracker for Personal Loans — Budgie`,
    metaDescription: msg`Record loans to friends or money borrowed from family. Track partial repayments and see how debts you include in net worth affect your total.`,
    seoKeywords: [msg`IOU tracker`, msg`personal loan tracker`, msg`money lent to friends`],
    relatedFeatureSlugs: ['debt-tracking', 'net-worth-tracker', 'account-management', 'installment-tracking'],
    publishedAt: '2026-12-16',
    updatedAt: '2026-12-16'
};
