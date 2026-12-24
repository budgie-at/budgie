/* oxlint-disable lingui/no-unlocalized-strings */
import { t } from '@lingui/core/macro';

import { createFeatureOgRoute } from '../../../../feature/utils/create-feature-og-route.util';

export const alt = 'Stock and ETF Tracker — Budgie';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default createFeatureOgRoute('stock-etf-tracking', i18n => ({
    title: t(i18n)`Stock and ETF Tracking`,
    tagline: t(i18n)`Your brokerage next to your bank accounts.`,
    tags: [t(i18n)`stocks`, t(i18n)`ETFs`, t(i18n)`return`]
}));
