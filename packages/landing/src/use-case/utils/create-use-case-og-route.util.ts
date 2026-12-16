import { USE_CASES_HUB_METADATA } from '../../app/[lang]/use-cases/metadata';
import { createFeatureOgRoute } from '../../feature/utils/create-feature-og-route.util';

import type { UseCaseMetadataInterface } from '../interface/use-case-metadata.interface';

export const createUseCaseOgRoute = (plateSlug: string | null, meta: Pick<UseCaseMetadataInterface, 'metaTitle' | 'tagline'>) =>
    createFeatureOgRoute(
        plateSlug,
        i18n => ({ tagline: i18n._(meta.tagline), title: i18n._(meta.metaTitle) }),
        USE_CASES_HUB_METADATA.title
    );
