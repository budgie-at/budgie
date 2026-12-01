/* oxlint-disable lingui/no-unlocalized-strings */
import { t } from '@lingui/core/macro';

import { createFeatureOgRoute } from '../../../../feature/utils/create-feature-og-route.util';

export const alt = 'Passive Income Tracking — Budgie';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default createFeatureOgRoute('passive-income-tracking', i18n => ({
    title: t(i18n)`Passive Income Tracking`,
    tagline: t(i18n)`Staking, dividends and interest in one place.`,
    tags: [t(i18n)`staking`, t(i18n)`dividends`, t(i18n)`interest`]
}));
