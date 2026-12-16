/* oxlint-disable lingui/no-unlocalized-strings */
import { t } from '@lingui/core/macro';

import { createFeatureOgRoute } from '../../../feature/utils/create-feature-og-route.util';

export const alt = 'All Budgie Features';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default createFeatureOgRoute('home-hero', i18n => ({
    title: t(i18n)`All Budgie Features`,
    tagline: t(i18n)`Offline-first. Private. AI-powered.`,
    tags: [t(i18n)`features`, t(i18n)`offline-first`, t(i18n)`privacy`]
}));
