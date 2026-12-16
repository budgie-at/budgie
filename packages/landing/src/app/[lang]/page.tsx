import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';

import { BlogSection } from '../../generic/component/blog-section/blog-section';
import { CapabilityBento } from '../../generic/component/capability-bento/capability-bento';
import { ComparisonSection } from '../../generic/component/comparison-section/comparison-section';
import { CtaSection } from '../../generic/component/cta-section/cta-section';
import { FaqSection } from '../../generic/component/faq-section/faq-section';
import { HeroSection } from '../../generic/component/hero-section/hero-section';
import { HomeTourSection } from '../../generic/component/home-tour-section/home-tour-section';
import { JsonLd } from '../../generic/component/json-ld/json-ld';
import { ProofBand } from '../../generic/component/proof-band/proof-band';
import { TestimonialsSection } from '../../generic/component/testimonials-section/testimonials-section';
import { TrustBanner } from '../../generic/component/trust-banner/trust-banner';
import { BASE_URL, OG_LOCALE_MAP } from '../../generic/constant/seo.constant';
import { buildAlternates } from '../../generic/utils/build-alternates.util';
import { buildLandingJsonLd } from '../../generic/utils/build-landing-json-ld.util';
import { getI18nInstance } from '../../i18n/app-router-i18n';
import { PageLangParam, initLingui } from '../../i18n/init-lingui';
import { UseCaseHomeSection } from '../../use-case/component/use-case-home-section/use-case-home-section';

import { HOME_PAGE_METADATA } from './metadata';

import type { Metadata } from 'next';

// eslint-disable-next-line func-style
export async function generateMetadata(props: PageLangParam): Promise<Metadata> {
    const { lang } = await props.params;
    const i18n = getI18nInstance(lang);

    return {
        title: { absolute: i18n._(HOME_PAGE_METADATA.metaTitle) },
        description: i18n._(HOME_PAGE_METADATA.metaDescription),
        alternates: buildAlternates(lang, ''),
        openGraph: {
            title: i18n._(HOME_PAGE_METADATA.openGraphTitle),
            description: i18n._(HOME_PAGE_METADATA.metaDescription),
            type: 'website',
            url: `${BASE_URL}/${lang}`,
            locale: OG_LOCALE_MAP[lang] ?? 'en_US',
            // oxlint-disable-next-line lingui/no-unlocalized-strings
            siteName: 'Budgie'
        }
    };
}

// eslint-disable-next-line max-lines-per-function -- Landing route composes every home section inline
export default async function LandingPage(props: PageLangParam) {
    const { lang } = await props.params;

    initLingui(lang);

    const i18n = getI18nInstance(lang);
    const softwareApplication = buildLandingJsonLd(i18n, lang);

    return (
        <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
            <JsonLd data={softwareApplication} />

            <HeroSection locale={lang} />
            <TrustBanner />

            <HomeTourSection locale={lang} />

            <CapabilityBento
                heading={<Trans>What an offline expense tracker can do</Trans>}
                locale={lang}
                lede={<Trans>Accounts, budgets, analytics, and bank imports — all stored privately on your phone.</Trans>}
            >
                <CapabilityBento.Anchor
                    alt={t(i18n)`Budgie settings screen showing the 100% offline and private card above app lock and screenshot protection`}
                    href={`/${lang}/offline-first`}
                    locale={lang}
                    scene="offline-first-expense-tracker-2"
                    slug="offline-first-expense-tracker"
                    title={<Trans>Offline-first expense tracker</Trans>}
                >
                    <Trans>
                        No account, no tracking, nothing uploaded to us. Your finances live on your phone, sync between your own Apple
                        devices through iCloud on iOS, and never need an internet connection to open, search, or calculate anything.
                    </Trans>
                </CapabilityBento.Anchor>

                <CapabilityBento.Cell
                    alt={t(i18n)`Budgie home screen with a total balance, savings accounts and money owed and lent`}
                    href={`/${lang}/features/net-worth-tracker`}
                    locale={lang}
                    scene="net-worth-tracker-2"
                    slug="net-worth-tracker"
                    title={<Trans>Net worth tracker for mobile</Trans>}
                >
                    <Trans>Cash, bank, savings, stocks, crypto and debt in one number, converted daily.</Trans>
                </CapabilityBento.Cell>

                <CapabilityBento.Cell
                    alt={t(i18n)`Budgie Monobank screen listing two cards and a car jar with their balances`}
                    href={`/${lang}/features/monobank-sync`}
                    locale={lang}
                    scene="monobank-sync-1"
                    slug="monobank-sync"
                    title={<Trans>Direct Monobank sync</Trans>}
                >
                    <Trans>Connect directly with your own read-only key. No middleman, no data broker.</Trans>
                </CapabilityBento.Cell>

                <CapabilityBento.Cell
                    alt={t(i18n)`Budgie budget details screen with a monthly budget bar and per-category limits`}
                    href={`/${lang}/features/budget-planning`}
                    locale={lang}
                    scene="budget-planning-2"
                    slug="budget-planning"
                    title={<Trans>Budget limits that match your payday</Trans>}
                >
                    <Trans>
                        Weekly, biweekly, monthly, or yearly budgets with per-category limits, with a fixed total or one set from your
                        income.
                    </Trans>
                </CapabilityBento.Cell>

                <CapabilityBento.Cell
                    alt={t(i18n)`Budgie analytics screen breaking spending down by category with amounts and percentages`}
                    href={`/${lang}/features/spending-analytics`}
                    locale={lang}
                    scene="spending-analytics-1"
                    slug="spending-analytics"
                    title={<Trans>Spending analytics that actually help</Trans>}
                >
                    <Trans>Category and tag breakdowns for any period, each one drilling into its transactions.</Trans>
                </CapabilityBento.Cell>

                <CapabilityBento.Cell
                    alt={t(i18n)`Budgie recurring payments calendar showing upcoming subscriptions on a monthly grid`}
                    href={`/${lang}/features/recurring-payments-calendar`}
                    locale={lang}
                    scene="recurring-payments-calendar-1"
                    slug="recurring-payments-calendar"
                    title={<Trans>Recurring payments calendar</Trans>}
                >
                    <Trans>Detected subscriptions and fixed costs laid out by date, so renewals stop surprising you.</Trans>
                </CapabilityBento.Cell>

                <CapabilityBento.Cell
                    alt={t(i18n)`Budgie home screen with a microphone button recording a voice entry over the accounts list`}
                    href={`/${lang}/features/voice-transaction-entry`}
                    locale={lang}
                    scene="voice-transaction-entry-1"
                    slug="voice-transaction-entry"
                    title={<Trans>Voice entry, transcribed on your phone</Trans>}
                >
                    <Trans>Say what you spent and Budgie logs it. The audio never leaves the device.</Trans>
                </CapabilityBento.Cell>

                <CapabilityBento.Cell
                    alt={t(i18n)`Budgie Settings screen with a Privacy card stating all financial data is stored locally on the device`}
                    href={`/${lang}/privacy`}
                    locale={lang}
                    scene="private-budget-app-alternative-1"
                    slug="private-budget-app-alternative"
                    title={<Trans>A private budget app alternative</Trans>}
                >
                    <Trans>Your finances stay in storage you control, with app lock, screenshot protection and encrypted sync.</Trans>
                </CapabilityBento.Cell>

                <CapabilityBento.Cell
                    alt={t(i18n)`Budgie new expense screen suggesting Transportation and Groceries categories above the amount keypad`}
                    href={`/${lang}/features/ai-auto-categorization`}
                    locale={lang}
                    scene="ai-auto-categorization-1"
                    slug="ai-auto-categorization"
                    title={<Trans>Categorization that runs on your phone</Trans>}
                >
                    <Trans>Category suggestions are computed on-device, so no transaction is sent to an AI service.</Trans>
                </CapabilityBento.Cell>
            </CapabilityBento>

            <UseCaseHomeSection locale={lang} />

            <ComparisonSection />

            <ProofBand locale={lang} />

            <TestimonialsSection />

            <FaqSection />
            <BlogSection locale={lang} />

            <CtaSection />
        </main>
    );
}
