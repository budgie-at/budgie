import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../../feature/constant/pillar.enum';
import { UseCaseMotifEnum } from '../../../../use-case/enum/use-case-motif.enum';

import type { UseCaseMetadataInterface } from '../../../../use-case/interface/use-case-metadata.interface';

export const SUBSCRIPTIONS_USE_CASE_METADATA: UseCaseMetadataInterface = {
    slug: 'subscriptions',
    pillar: PillarEnum.PLANNING,
    motif: UseCaseMotifEnum.CALENDAR,
    title: msg`Subscriptions`,
    tagline: msg`Check expected renewals on a calendar and choose which reminders to receive.`,
    metaTitle: msg`Subscription Tracker and Renewal Calendar — Budgie`,
    metaDescription: msg`Find recurring payments in your history and see expected renewal dates. Set optional reminders in Budgie and cancel directly with the provider.`,
    seoKeywords: [msg`subscription tracker`, msg`recurring payments calendar`, msg`renewal reminder app`],
    relatedFeatureSlugs: ['recurring-payments-calendar', 'spending-analytics', 'expense-tracking', 'budget-planning'],
    publishedAt: '2026-12-16',
    updatedAt: '2026-12-16'
};
