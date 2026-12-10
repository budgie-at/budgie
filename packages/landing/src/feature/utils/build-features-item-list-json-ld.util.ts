/* oxlint-disable lingui/no-unlocalized-strings */
import { msg } from '@lingui/core/macro';

import { BASE_URL, WEBSITE_ID } from '../../generic/constant/seo.constant';
import { FEATURE_REGISTRY } from '../constant/feature-registry.constant';

import type { I18n } from '@lingui/core';

export const buildFeaturesItemListJsonLd = (i18n: I18n, locale: string): Record<string, unknown> => ({
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: i18n._(msg`Budgie Features`),
    inLanguage: locale,
    isPartOf: { '@id': WEBSITE_ID },
    url: `${BASE_URL}/${locale}/features`,
    itemListElement: FEATURE_REGISTRY.map((entry, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: i18n._(entry.name),
        url: `${BASE_URL}/${locale}/features/${entry.slug}`
    }))
});
