/* oxlint-disable lingui/no-unlocalized-strings */
import { createFeatureOgRoute } from '../../../feature/utils/create-feature-og-route.util';
import { fitText } from '../../../generic/utils/fit-text.util';

import { PRIVACY_PILLAR_HUB_METADATA } from './metadata';

export const alt = 'Private Expense Tracker — On-Device — Budgie';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const MAX_OG_TAGLINE_CHARS = 140;

export default createFeatureOgRoute('private-budget-app-alternative', i18n => ({
    title: i18n._(PRIVACY_PILLAR_HUB_METADATA.metaTitle),
    tagline: fitText(i18n._(PRIVACY_PILLAR_HUB_METADATA.metaDescription), MAX_OG_TAGLINE_CHARS),
    tags: PRIVACY_PILLAR_HUB_METADATA.seoKeywords.slice(0, 3).map(keyword => i18n._(keyword))
}));
