import { msg } from '@lingui/core/macro';
import { ImageResponse } from 'next/og';

import { isDefined } from '@rnw-community/shared';

import { OgCard } from '../../generic/component/og-card/og-card';
import { OG_IMAGE_SIZE } from '../../generic/constant/og-image.constant';
import { resolveOgPlate } from '../../generic/utils/resolve-og-plate.util';
import { getI18nInstance } from '../../i18n/app-router-i18n';

import type { PageLangParam } from '../../i18n/init-lingui';
import type { FeatureOgCopyInterface } from '../interface/feature-og-copy.interface';
import type { I18n } from '@lingui/core';

export const createFeatureOgRoute =
    (plateSlug: string | null, getCopy: (i18n: I18n) => FeatureOgCopyInterface, label = msg`Feature`) =>
    async ({ params }: PageLangParam) => {
        const { lang } = await params;
        const i18n = getI18nInstance(lang);
        const plate = isDefined(plateSlug) ? resolveOgPlate(plateSlug, lang) : null;

        return new ImageResponse(<OgCard label={i18n._(label)} {...(isDefined(plate) && { plate })} {...getCopy(i18n)} />, OG_IMAGE_SIZE);
    };
