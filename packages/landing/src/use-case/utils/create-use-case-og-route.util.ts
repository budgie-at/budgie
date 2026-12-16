import { USE_CASES_HUB_METADATA } from '../../app/[lang]/use-cases/metadata';
import { createLabeledOgImage } from '../../generic/utils/create-labeled-og-image.util';
import { resolveOgPlate } from '../../generic/utils/resolve-og-plate.util';
import { getI18nInstance } from '../../i18n/app-router-i18n';

import type { PageLangParam } from '../../i18n/init-lingui';
import type { UseCaseMetadataInterface } from '../interface/use-case-metadata.interface';

export const createUseCaseOgRoute =
    (plateSlug: string, meta: Pick<UseCaseMetadataInterface, 'metaDescription' | 'metaTitle'>) =>
    async ({ params }: PageLangParam) => {
        const { lang } = await params;
        const i18n = getI18nInstance(lang);

        return createLabeledOgImage(
            i18n._(USE_CASES_HUB_METADATA.title),
            i18n._(meta.metaTitle),
            i18n._(meta.metaDescription),
            resolveOgPlate(plateSlug, lang)
        );
    };
