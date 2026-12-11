/* oxlint-disable lingui/no-unlocalized-strings */
import { msg } from '@lingui/core/macro';

import { isDefined } from '@rnw-community/shared';

import { version } from '../../../package.json';
import { APP_STORE_URL, GOOGLE_PLAY_URL } from '../constant/app-store.constant';
import { BASE_URL, ORGANIZATION_ID, SOFTWARE_APPLICATION_ID } from '../constant/seo.constant';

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
    '@id': SOFTWARE_APPLICATION_ID,
    '@type': 'SoftwareApplication',
    name: 'Budgie',
    applicationCategory: 'FinanceApplication',
    applicationSubCategory: 'PersonalFinance',
    operatingSystem: 'iOS, Android',
    softwareVersion: version,
    isAccessibleForFree: true,
    description: i18n._(
        msg`Free, privacy-first offline expense tracker and budget planner for iOS and Android. No account, no subscription, and your financial data stays on your device.`
    ),
    url: `${BASE_URL}/${locale}`,
    installUrl: [APP_STORE_URL, GOOGLE_PLAY_URL],
    downloadUrl: [APP_STORE_URL, GOOGLE_PLAY_URL],
    sameAs: [APP_STORE_URL, GOOGLE_PLAY_URL, 'https://github.com/budgie-at/budgie'],
    inLanguage: locale,
    image: `${BASE_URL}/images/design-mode/ai-budgeting-app-4x.jpg`,
    screenshot: buildScreenshotUrls(locale),
    featureList: [
        i18n._(msg`Offline-first expense tracking`),
        i18n._(msg`Flexible budgets, rollover, and sinking funds`),
        i18n._(msg`iCloud sync and family sharing on iOS`),
        i18n._(msg`On-device receipt scanning`),
        i18n._(msg`On-device AI auto-categorization and voice entry`),
        i18n._(msg`Direct Monobank and EU bank sync via Enable Banking`),
        i18n._(msg`CSV, Erste PDF, and PrivatBank Excel import`),
        i18n._(msg`Multi-currency net worth tracker with historical rates`),
        i18n._(msg`Recurring payments calendar and runway`),
        i18n._(msg`Siri budget questions and Home Screen widgets`),
        i18n._(msg`PIN encryption, biometric lock, and screenshot protection`),
        i18n._(msg`Full database backup and CSV export`)
    ],
    author: { '@id': ORGANIZATION_ID },
    publisher: { '@id': ORGANIZATION_ID },
    offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
        availability: 'https://schema.org/InStock',
        url: `${BASE_URL}/${locale}`
    }
});
