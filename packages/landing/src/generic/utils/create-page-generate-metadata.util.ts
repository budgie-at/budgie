import { getI18nInstance } from '../../i18n/app-router-i18n';

import { buildPageMetadata } from './build-page-metadata.util';

import type { PageLangParam } from '../../i18n/init-lingui';
import type { PageGenerateMetadataSourceInterface } from '../interface/page-generate-metadata-source.interface';
import type { Metadata } from 'next';

export const createPageGenerateMetadata =
    (pathPrefix: string) =>
    (meta: PageGenerateMetadataSourceInterface) =>
    async (props: PageLangParam): Promise<Metadata> => {
        const { lang } = await props.params;
        const i18n = getI18nInstance(lang);

        return buildPageMetadata({
            locale: lang,
            path: `${pathPrefix}${meta.slug}`,
            title: i18n._(meta.metaTitle),
            description: i18n._(meta.metaDescription),
            publishedAt: meta.publishedAt,
            updatedAt: meta.updatedAt
        });
    };
