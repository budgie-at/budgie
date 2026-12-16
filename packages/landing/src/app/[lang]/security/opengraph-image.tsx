/* oxlint-disable lingui/no-unlocalized-strings */
import { t } from '@lingui/core/macro';

import { createFeatureOgRoute } from '../../../feature/utils/create-feature-og-route.util';

import { SECURITY_PILLAR_HUB_METADATA } from './metadata';

export const alt = 'Budget App Security, PIN Lock and Backups — Budgie';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default createFeatureOgRoute(
    'pin-app-lock',
    i18n => ({
        tagline: t(i18n)`A four-digit PIN locks Budgie and encrypts the database on your device.`,
        title: i18n._(SECURITY_PILLAR_HUB_METADATA.metaTitle)
    }),
    SECURITY_PILLAR_HUB_METADATA.title
);
