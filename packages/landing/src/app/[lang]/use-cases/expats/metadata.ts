import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../../feature/constant/pillar.enum';
import { UseCaseMotifEnum } from '../../../../use-case/enum/use-case-motif.enum';

import type { UseCaseMetadataInterface } from '../../../../use-case/interface/use-case-metadata.interface';

export const EXPATS_USE_CASE_METADATA: UseCaseMetadataInterface = {
    slug: 'expats',
    pillar: PillarEnum.BANK,
    motif: UseCaseMotifEnum.GLOBE,
    title: msg`Expats`,
    tagline: msg`Track balances in different currencies and separate transfers between your accounts from money you give to family.`,
    metaTitle: msg`Multi-Currency Budget App for Expats — Budgie`,
    metaDescription: msg`Track accounts in multiple currencies. Record transfers between your own accounts, log fees separately and see totals in your preferred currency.`,
    seoKeywords: [msg`budget app for expats`, msg`multi-currency expense tracker`, msg`money sent home tracker`],
    relatedFeatureSlugs: ['multi-currency', 'account-transfers', 'bank-fee-tracking', 'net-worth-tracker'],
    publishedAt: '2026-12-16',
    updatedAt: '2026-12-16'
};
