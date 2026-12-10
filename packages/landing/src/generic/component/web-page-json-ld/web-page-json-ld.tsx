/* oxlint-disable lingui/no-unlocalized-strings -- schema.org keys, not user-facing copy */
import { BASE_URL, ORGANIZATION_ID, SOFTWARE_APPLICATION_ID, WEBSITE_ID } from '../../constant/seo.constant';
import { JsonLd } from '../json-ld/json-ld';

interface Props {
    readonly description: string;
    readonly locale: string;
    readonly publishedAt: string;
    readonly path: string;
    readonly title: string;
    readonly updatedAt: string;
}

export const WebPageJsonLd = ({ description, locale, path, publishedAt, title, updatedAt }: Props) => {
    const url = `${BASE_URL}/${locale}${path}`;
    const data = {
        '@context': 'https://schema.org',
        '@id': `${url}#webpage`,
        '@type': 'WebPage',
        name: title,
        description,
        url,
        datePublished: publishedAt,
        dateModified: updatedAt,
        inLanguage: locale,
        isPartOf: { '@id': WEBSITE_ID },
        publisher: { '@id': ORGANIZATION_ID },
        about: { '@id': SOFTWARE_APPLICATION_ID },
        breadcrumb: { '@id': `${url}#breadcrumb` }
    };

    return <JsonLd data={data} />;
};
