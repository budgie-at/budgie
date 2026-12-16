import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../../feature/constant/pillar.enum';
import { UseCaseMotifEnum } from '../../../../use-case/enum/use-case-motif.enum';

import type { UseCaseMetadataInterface } from '../../../../use-case/interface/use-case-metadata.interface';

export const INVESTORS_USE_CASE_METADATA: UseCaseMetadataInterface = {
    slug: 'investors',
    pillar: PillarEnum.AI,
    motif: UseCaseMotifEnum.CHART,
    title: msg`Investors`,
    tagline: msg`See how your investments, cash and debts contribute to your net worth.`,
    metaTitle: msg`Net Worth Tracker for Investors — Budgie`,
    metaDescription: msg`Track stocks, ETFs and crypto alongside cash and debt. Choose which accounts count toward net worth and see how your estimated total changes over time.`,
    seoKeywords: [msg`net worth tracker for investors`, msg`stock and crypto portfolio tracker`, msg`net worth with debts`],
    relatedFeatureSlugs: ['net-worth-tracker', 'stock-etf-tracking', 'crypto-investment-tracking', 'holding-price-history'],
    publishedAt: '2026-12-16',
    updatedAt: '2026-12-16'
};
