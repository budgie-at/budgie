/* oxlint-disable lingui/no-unlocalized-strings */
import { t } from '@lingui/core/macro';

import { createLabeledOgImage } from '../../../generic/utils/create-labeled-og-image.util';
import { resolveOgPlate } from '../../../generic/utils/resolve-og-plate.util';
import { getI18nInstance } from '../../../i18n/app-router-i18n';

import { SECURITY_PILLAR_HUB_METADATA } from './metadata';

export const alt = 'Budget App Security: PIN, Biometrics, Backups — Budgie';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const OgImage = async ({ params }: { params: Promise<{ lang: string }> }) => {
    const { lang } = await params;
    const i18n = getI18nInstance(lang);

    return createLabeledOgImage({
        label: t(i18n)`Security`,
        plate: resolveOgPlate('pin-app-lock', lang),
        tagline: t(i18n)`A four-digit PIN locks Budgie and encrypts the database on your device`,
        title: i18n._(SECURITY_PILLAR_HUB_METADATA.metaTitle)
    });
};

export default OgImage;
