/* oxlint-disable lingui/no-unlocalized-strings */
import { msg } from '@lingui/core/macro';

import { isDefined } from '@rnw-community/shared';

import { version } from '../../../package.json';
import { APP_STORE_URL } from '../constant/app-store.constant';
import { BASE_URL, ORGANIZATION_ID } from '../constant/seo.constant';

import { resolveMediaAssetPath } from './resolve-media-asset-path.util';
import { resolveMediaAsset } from './resolve-media-asset.util';

import type { I18n } from '@lingui/core';

const HOME_SCREENSHOT_SCENES = [
    ['expense-tracking', 'expense-tracking-1'],
    ['mcc-auto-category', 'mcc-auto-category-1'],
    ['monobank-sync', 'monobank-sync-1'],
    ['spending-analytics', 'spending-analytics-1'],
    ['offline-first-expense-tracker', 'offline-first-expense-tracker-1']
] as const;

const buildScreenshotUrls = (locale: string): string[] =>
    HOME_SCREENSHOT_SCENES.map(([slug, scene]) => resolveMediaAsset(slug, scene, locale).light)
        .filter(isDefined)
        .map(asset => `${BASE_URL}${resolveMediaAssetPath(asset)}@2x.webp`);

export const buildLandingJsonLd = (i18n: I18n, locale: string): Record<string, unknown> => ({
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Budgie',
    applicationCategory: 'FinanceApplication',
    applicationSubCategory: 'PersonalFinance',
    operatingSystem: 'iOS, Android',
    softwareVersion: version,
    description: i18n._(msg`Privacy-first expense tracker that keeps your financial data on your device.`),
    url: `${BASE_URL}/${locale}`,
    installUrl: APP_STORE_URL,
    downloadUrl: APP_STORE_URL,
    inLanguage: locale,
    image: `${BASE_URL}/images/design-mode/ai-budgeting-app-4x.jpg`,
    screenshot: buildScreenshotUrls(locale),
    featureList: [
        i18n._(msg`Offline-first expense tracking`),
        i18n._(msg`On-device AI auto-categorization`),
        i18n._(msg`Voice transaction entry`),
        i18n._(msg`Monobank bank sync`),
        i18n._(msg`CSV and PDF import`),
        i18n._(msg`Net worth tracker`),
        i18n._(msg`Multi-currency`),
        i18n._(msg`On-device encryption`),
        i18n._(msg`PIN and biometric lock`),
        i18n._(msg`Screenshot protection`),
        i18n._(msg`Database backup and restore`)
    ],
    author: { '@id': ORGANIZATION_ID },
    offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
        availability: 'https://schema.org/InStock',
        url: `${BASE_URL}/${locale}`
    }
});
