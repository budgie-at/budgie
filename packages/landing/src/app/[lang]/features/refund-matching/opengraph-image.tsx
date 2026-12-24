/* oxlint-disable lingui/no-unlocalized-strings */
import { t } from '@lingui/core/macro';

import { createFeatureOgRoute } from '../../../../feature/utils/create-feature-og-route.util';

export const alt = 'Automatic Refund Matching — Budgie';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default createFeatureOgRoute('convert-to-refund', i18n => ({
    title: t(i18n)`Refund Matching`,
    tagline: t(i18n)`A refund is not income. Budgie pairs it with the purchase.`,
    tags: [t(i18n)`refunds`, t(i18n)`net spending`, t(i18n)`automatic`]
}));
