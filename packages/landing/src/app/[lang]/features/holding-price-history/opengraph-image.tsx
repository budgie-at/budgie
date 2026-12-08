/* oxlint-disable lingui/no-unlocalized-strings */
import { t } from '@lingui/core/macro';

import { createFeatureOgRoute } from '../../../../feature/utils/create-feature-og-route.util';

export const alt = 'Stock, ETF and Crypto Price Charts — Budgie';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default createFeatureOgRoute('crypto-investment-tracking', i18n => ({
    title: t(i18n)`Holding Price Charts`,
    tagline: t(i18n)`The price history behind every holding.`,
    tags: [t(i18n)`price`, t(i18n)`history`, t(i18n)`position`]
}));
