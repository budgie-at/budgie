import { msg } from '@lingui/core/macro';

import { PillarEnum } from '../../../feature/constant/pillar.enum';

import type { PillarHubMetadataInterface } from '../../../feature/interface/pillar-hub-metadata.interface';

export const AI_FEATURES_PILLAR_HUB_METADATA: PillarHubMetadataInterface = {
    slug: 'ai-features',
    pillar: PillarEnum.AI,
    title: msg`On-Device AI Finance — Private AI for Your Money`,
    metaTitle: msg`On-Device AI Finance App — Private AI — Budgie`,
    metaDescription: msg`Budgie's AI runs on your phone, not in the cloud: category suggestions, voice entry, and merchant clean-up with nothing sent to a server.`,
    seoKeywords: [
        msg`on-device AI finance`,
        msg`private AI budget app`,
        msg`offline AI expense tracker`,
        msg`AI auto-categorization app`,
        msg`offline AI finance app`,
        msg`on-device AI budget app`
    ],
    relatedArticleSlugs: ['on-device-ai-budget-app-explainer', 'apple-pay-shortcuts-instructions', 'cloud-budgeting-privacy-risks'],
    publishedAt: '2026-05-07',
    updatedAt: '2026-12-10'
};
