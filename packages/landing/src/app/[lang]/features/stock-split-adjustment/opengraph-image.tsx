/* oxlint-disable lingui/no-unlocalized-strings */
import { t } from '@lingui/core/macro';

import { createFeatureOgRoute } from '../../../../feature/utils/create-feature-og-route.util';

export const alt = 'Automatic Stock Split Adjustment — Budgie';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default createFeatureOgRoute('stock-split-adjustment', i18n => ({
    title: t(i18n)`Automatic Stock Splits`,
    tagline: t(i18n)`Your share count and return stay right.`,
    tags: [t(i18n)`splits`, t(i18n)`shares`, t(i18n)`return`]
}));
