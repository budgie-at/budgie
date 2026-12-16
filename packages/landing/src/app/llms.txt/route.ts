/* oxlint-disable lingui/no-unlocalized-strings -- plain-text file for crawlers, not rendered UI */
import { ARTICLE_REGISTRY } from '../../blog/constant/article-registry.constant';
import { PILLAR_HUB_REGISTRY } from '../../feature/constant/pillar-hub-registry.constant';
import { APP_STORE_URL, GOOGLE_PLAY_URL } from '../../generic/constant/app-store.constant';
import { BASE_URL, LOCALES } from '../../generic/constant/seo.constant';
import { getI18nInstance } from '../../i18n/app-router-i18n';
import { USE_CASE_REGISTRY } from '../../use-case/constant/use-case-registry.constant';
import { BLOG_INDEX_METADATA } from '../[lang]/blog/metadata';
import { CHANGELOG_METADATA } from '../[lang]/changelog/metadata';
import { FEATURES_HUB_METADATA } from '../[lang]/features/hub-metadata';
import { FEATURE_METADATA_LIST } from '../[lang]/features/metadata';
import { HOME_PAGE_METADATA } from '../[lang]/metadata';
import { USE_CASES_HUB_METADATA } from '../[lang]/use-cases/metadata';
import sitemap from '../sitemap';

import type { MessageDescriptor } from '@lingui/core';

const SOURCE_LOCALE = 'en';
const GROUPS = ['Overview', 'Topics', 'Use cases', 'Features', 'Blog', 'Other'] as const;
const [OVERVIEW, TOPICS, USE_CASES, FEATURES, BLOG, OTHER] = GROUPS;

const SUMMARY =
    'Budgie is a free, privacy-first, offline-first expense tracker and budget planner for iOS and Android. No Budgie account, no subscription, and no Budgie server holding your transactions. Financial data stays on your device, encrypted once you set a PIN, with optional encrypted iCloud sync and family sharing on iOS. Budgie is source-available under the O’Saasy license.';

const PRODUCT_FACTS = [
    '- **Price:** Free. No subscription, no paywall, no paid tier, no ads.',
    '- **Platforms:** iOS (App Store) and Android (Google Play).',
    '- **Privacy & storage:** Offline-first local database on your device, encrypted with your PIN when App Lock is enabled. Optional encrypted iCloud backup, device sync, and family sharing on iOS. Zero third-party ad or analytics SDKs.',
    '- **Bank sync & imports:** Direct Monobank API token sync, EU banks (such as N26 and Trade Republic) through your own Enable Banking app, Binance sync, Erste Bank George PDF import, PrivatBank Privat24 Excel import, Inzhur fund import, and universal CSV import.',
    '- **Budgets & analytics:** Weekly/biweekly/monthly/yearly budgets, rollover, daily safe-to-spend, sinking funds, event budgets, runway, recurring payments calendar, debt and installment tracking, and multi-currency net worth with historical exchange rates.',
    '- **On-device capture & AI:** On-device receipt scanning, offline voice transaction entry, on-device AI category/tag/transaction suggestions, Apple Pay Shortcuts automation, and Siri budget questions.',
    `- **Download (iOS):** ${APP_STORE_URL}`,
    `- **Download (Android):** ${GOOGLE_PLAY_URL}`,
    '- **Source code:** https://github.com/budgie-at/budgie (O’Saasy source-available license)'
];

const buildPageIndex = () => {
    const i18n = getI18nInstance(SOURCE_LOCALE);
    const describe = (group: (typeof GROUPS)[number], title: MessageDescriptor, description: MessageDescriptor) =>
        ({
            group,
            title: i18n._(title),
            description: i18n._(description)
        }) as const;

    return new Map([
        ['', describe(OVERVIEW, HOME_PAGE_METADATA.metaTitle, HOME_PAGE_METADATA.metaDescription)],
        ['/features', describe(OVERVIEW, FEATURES_HUB_METADATA.title, FEATURES_HUB_METADATA.description)],
        ['/blog', describe(OVERVIEW, BLOG_INDEX_METADATA.title, BLOG_INDEX_METADATA.description)],
        ['/changelog', describe(OVERVIEW, CHANGELOG_METADATA.title, CHANGELOG_METADATA.description)],
        ...PILLAR_HUB_REGISTRY.map(entry => [`/${entry.slug}`, describe(TOPICS, entry.title, entry.metaDescription)] as const),
        ['/use-cases', describe(USE_CASES, USE_CASES_HUB_METADATA.title, USE_CASES_HUB_METADATA.metaDescription)],
        ...USE_CASE_REGISTRY.map(entry => [`/use-cases/${entry.slug}`, describe(USE_CASES, entry.title, entry.metaDescription)] as const),
        ...FEATURE_METADATA_LIST.map(entry => [`/features/${entry.slug}`, describe(FEATURES, entry.name, entry.metaDescription)] as const),
        ...ARTICLE_REGISTRY.map(entry => [`/blog/${entry.slug}`, describe(BLOG, entry.title, entry.seoDescription)] as const)
    ]);
};

const buildLlmsTxt = (): string => {
    const pageIndex = buildPageIndex();
    const sourcePrefix = `${BASE_URL}/${SOURCE_LOCALE}`;
    const pages = sitemap()
        .map(entry => entry.url)
        .filter(url => url.startsWith(sourcePrefix))
        .map(url => {
            const page = pageIndex.get(url.slice(sourcePrefix.length));

            return { url, group: page?.group ?? OTHER, title: page?.title ?? url, description: page?.description ?? '' };
        });
    const sections = GROUPS.flatMap(group => {
        const links = pages
            .filter(page => page.group === group)
            .map(page => `- [${page.title}](${page.url})${page.description === '' ? '' : `: ${page.description}`}`);

        return links.length === 0 ? [] : [`### ${group}`, '', ...links, ''];
    });
    const translatedLocales = LOCALES.filter(locale => locale !== SOURCE_LOCALE);
    const languageNames = new Intl.DisplayNames([SOURCE_LOCALE], { type: 'language' });
    const localeHomes = LOCALES.map(locale => `- [${languageNames.of(locale)}](${BASE_URL}/${locale})`);

    return [
        '# Budgie',
        '',
        `> ${SUMMARY}`,
        '',
        '## Product Facts',
        '',
        ...PRODUCT_FACTS,
        '',
        '## Sections',
        '',
        ...sections,
        '## Translations',
        '',
        `Every page above also exists under ${new Intl.ListFormat(SOURCE_LOCALE).format(translatedLocales.map(locale => `/${locale}`))} with the same slug as its English page.`,
        '',
        ...localeHomes,
        ''
    ].join('\n');
};

export const GET = () =>
    new Response(buildLlmsTxt(), {
        headers: {
            'cache-control': 'public, max-age=3600, s-maxage=86400',
            'content-type': 'text/plain; charset=utf-8'
        }
    });
