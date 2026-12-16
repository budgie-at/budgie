import { t } from '@lingui/core/macro';

import { createLabeledOgImage } from '../../generic/utils/create-labeled-og-image.util';
import { resolveOgPlate } from '../../generic/utils/resolve-og-plate.util';
import { getI18nInstance } from '../../i18n/app-router-i18n';

import type { PageLangParam } from '../../i18n/init-lingui';
import type { FeatureOgCopyInterface } from '../interface/feature-og-copy.interface';
import type { I18n } from '@lingui/core';

export const createFeatureOgRoute =
    (plateSlug: string, getCopy: (i18n: I18n) => FeatureOgCopyInterface) =>
    async ({ params }: PageLangParam) => {
        const { lang } = await params;
        const i18n = getI18nInstance(lang);

        return createLabeledOgImage({ label: t(i18n)`Feature`, plate: resolveOgPlate(plateSlug, lang), ...getCopy(i18n) });
    };
