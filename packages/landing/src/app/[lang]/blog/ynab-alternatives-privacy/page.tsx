/* eslint-disable max-lines, max-lines-per-function */
import { Trans } from '@lingui/react/macro';
import Link from 'next/link';

import { BlogArticleContent } from '../../../../blog/component/blog-article-content/blog-article-content';
import { BlogArticleHeading } from '../../../../blog/component/blog-article-heading/blog-article-heading';
import { BlogArticleHero } from '../../../../blog/component/blog-article-hero/blog-article-hero';
import { BlogArticleListItem } from '../../../../blog/component/blog-article-list-item/blog-article-list-item';
import { BlogArticleList } from '../../../../blog/component/blog-article-list/blog-article-list';
import { BlogArticleMeta } from '../../../../blog/component/blog-article-meta/blog-article-meta';
import { BlogArticlePageShell } from '../../../../blog/component/blog-article-page-shell/blog-article-page-shell';
import { BlogArticleProse } from '../../../../blog/component/blog-article-prose/blog-article-prose';
import { BlogArticleSection } from '../../../../blog/component/blog-article-section/blog-article-section';
import { BlogArticleSubheading } from '../../../../blog/component/blog-article-subheading/blog-article-subheading';
import { BlogBreadcrumbCurrent } from '../../../../blog/component/blog-breadcrumb-current/blog-breadcrumb-current';
import { BlogBreadcrumbLink } from '../../../../blog/component/blog-breadcrumb-link/blog-breadcrumb-link';
import { BlogBreadcrumbs } from '../../../../blog/component/blog-breadcrumbs/blog-breadcrumbs';
import { BlogFaqItem } from '../../../../blog/component/blog-faq-item/blog-faq-item';
import { BlogFaqSection } from '../../../../blog/component/blog-faq-section/blog-faq-section';
import { createBlogGenerateMetadata } from '../../../../blog/utils/create-blog-generate-metadata.util';
import { PageLangParam, initLingui } from '../../../../i18n/init-lingui';
import { Badge } from '../../../../ui/badge';

import { ARTICLE_METADATA } from './metadata';

export const generateMetadata = createBlogGenerateMetadata(ARTICLE_METADATA);

export default async function YnabAlternativesPrivacyArticle(props: PageLangParam) {
    const { lang } = await props.params;
    initLingui(lang);

    return (
        <BlogArticlePageShell article={ARTICLE_METADATA} lang={lang}>
            <BlogArticleHero article={ARTICLE_METADATA} locale={lang}>
                <BlogBreadcrumbs>
                    <BlogBreadcrumbLink href={`/${lang}`} position={1}>
                        <Trans>Home</Trans>
                    </BlogBreadcrumbLink>
                    <BlogBreadcrumbLink href={`/${lang}/blog`} position={2}>
                        <Trans>Blog</Trans>
                    </BlogBreadcrumbLink>
                    <BlogBreadcrumbCurrent position={3}>
                        <Trans>Best YNAB Alternatives for Privacy in 2026</Trans>
                    </BlogBreadcrumbCurrent>
                </BlogBreadcrumbs>

                <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight mb-6">
                    <Trans>Best YNAB Alternatives for Privacy in 2026</Trans>
                </h1>

                <p className="text-lg md:text-xl text-muted-foreground mb-6">
                    <Trans>
                        An honest 2026 comparison of private YNAB replacements—covering storage models, bank sync, mobile support, and
                        step-by-step migration.
                    </Trans>
                </p>

                <BlogArticleMeta
                    author={ARTICLE_METADATA.author}
                    date={ARTICLE_METADATA.date}
                    locale={lang}
                    readingTimeMinutes={ARTICLE_METADATA.readingTimeMinutes}
                    tags={
                        <>
                            <Badge variant="secondary">
                                <Trans>ynab</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>alternatives</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>privacy</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>comparison</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>offline-first</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>source-available</Trans>
                            </Badge>
                        </>
                    }
                />
            </BlogArticleHero>

            <BlogArticleContent>
                <BlogArticleSection>
                    <BlogArticleProse>
                        <Trans>
                            The strongest privacy-focused YNAB alternatives in 2026 replace centralized vendor servers with local-first or
                            self-hosted storage: <strong>Budgie</strong> (a{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/features/subscription-free-budget-app`}
                            >
                                free, subscription-free mobile app
                            </Link>{' '}
                            for iOS and Android with encrypted iCloud sync on iOS), <strong>Actual Budget</strong> (open-source, self-hosted
                            envelope budgeting), and <strong>Firefly III</strong> (open-source self-hosted finance management). Cloud tools
                            such as Copilot, Monarch Money, and Lunch Money remain convenient for households wanting web dashboards, though
                            they rely on paid subscriptions and remote aggregation.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Key Takeaways</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Cloud dependency drives most switches:</strong> YNAB stores your entire budget on company servers
                                and pairs automatic bank sync with third-party data aggregators.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Mobile-first vs. self-hosted desktop:</strong> Actual Budget and Firefly III excel when you want to
                                run your own server; Budgie delivers offline-first tracking straight on iOS and Android with zero server
                                maintenance.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Core planning workflows carry over:</strong>{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/budget-planning`}>
                                    Flexible budget periods with rollover
                                </Link>
                                ,{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/sinking-funds`}>
                                    sinking funds
                                </Link>
                                , runway, and{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/features/recurring-payments-calendar`}
                                >
                                    recurring bill calendars
                                </Link>{' '}
                                let you plan ahead without cloud lock-in.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Migration takes under an hour:</strong> Export YNAB’s budget ZIP, import your register via CSV or
                                start cleanly from current balances, and run both in parallel for one cycle.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Why People Leave YNAB for Private Alternatives</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            YNAB’s envelope method helped millions stop living paycheck to paycheck, yet three structural frustrations push
                            longtime budgeters toward alternatives:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Ongoing paid subscription cost:</strong> Ever since YNAB moved away from one-time desktop licenses,
                                staying on the platform requires an annual or monthly paid subscription just to view your own multi-year
                                history.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Centralized storage and aggregator exposure:</strong> YNAB holds your balances and transactions on
                                company servers, while automatic connections route through third-party bank aggregators—risks unpacked in{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/blog/cloud-budgeting-privacy-risks`}
                                >
                                    our cloud budgeting privacy analysis
                                </Link>
                                .
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Loss of local file ownership:</strong> Many YNAB 4 veterans miss holding a database on hardware they
                                control, independent of outages or pricing shifts.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>How to Evaluate a Privacy-Respecting YNAB Replacement</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>Judge every candidate across five practical dimensions before moving years of records:</Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Data custody:</strong> Local-first device storage and user-hosted servers offer stronger privacy
                                than standard vendor clouds where company staff or partners can query unencrypted rows.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Bank sync optionality:</strong> Prefer tools where manual entry, statement imports, and direct
                                read-only bank keys work cleanly without forcing an intermediary aggregator.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Inspectable code:</strong> Open-source and source-available repositories let researchers verify zero
                                telemetry claims rather than trusting legal prose alone.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Aligned business model:</strong> Free community tools, self-hosted software, or transparent
                                licensing avoid incentives to monetize spending profiles.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Portable exports:</strong> Standard CSV exports and full backups guarantee you can switch again
                                whenever your needs change.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Top YNAB Alternatives Compared Honestly</Trans>
                    </BlogArticleHeading>

                    <BlogArticleSubheading>
                        <Trans>1. Budgie: Offline-First Mobile Budgeting Without Subscriptions</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Budgie is built from the ground up for iOS (App Store) and Android (Google Play) with zero Budgie account, zero
                            server holding your ledger, and zero subscription or paywall. Your transactions live in a PIN-encrypted local
                            database on your phone, protected by Face ID, Touch ID, or fingerprint unlock and screenshot protection.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Budgeting &amp; forecasting:</strong> Weekly, biweekly, monthly, and yearly budgets with rollover,
                                daily safe-to-spend, sinking funds, event budgets,{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/runway`}>
                                    runway estimates
                                </Link>
                                , recurring payments calendar, debt/installment tracking, and{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/multi-currency`}>
                                    multi-currency net worth
                                </Link>{' '}
                                with historical exchange rates.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Direct sync &amp; flexible imports:</strong> Connect Monobank via personal API token, EU banks (such
                                as N26 and Trade Republic) through your own Enable Banking app, or Binance read-only—or import{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/csv-import`}>
                                    CSV files
                                </Link>
                                , Erste Bank George PDFs, PrivatBank Privat24 Excel files, and Inzhur statements offline.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Fast capture &amp; iOS sync:</strong> On-device receipt scanning, offline voice entry, on-device AI
                                category/tag suggestions, Apple Pay Shortcuts, Siri budget questions, plus optional end-to-end encrypted
                                iCloud backup, automatic iPhone/iPad sync, and Family Sharing for chosen accounts and budgets on iOS.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Trade-offs:</strong> Focused on mobile rather than a browser desktop app; source-available under the
                                O’Saasy license rather than an OSI open-source license.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <BlogArticleSubheading>
                        <Trans>2. Actual Budget: Open-Source Envelope Budgeting</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Actual Budget mirrors YNAB’s envelope workflow closely and is fully open source. You can run it locally on
                            desktop or deploy your own lightweight sync server for web and multi-device access, with optional community
                            bank-sync plugins. Trade-offs: self-hosting requires technical setup, and mobile use relies on a web wrapper
                            rather than native phone apps.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>3. Firefly III: Self-Hosted Financial Control Center</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Firefly III is a mature open-source web application built for self-hosters comfortable managing Docker
                            containers and database backups. It shines on deep rule automation, multi-account reporting, and custom API
                            workflows, though setup is heavier and there is no official native mobile app (see how{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/features/self-hosted-finance-app-mobile`}
                            >
                                mobile offline-first compares to self-hosting
                            </Link>
                            ).
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>4. Copilot, Monarch Money, and Lunch Money (Cloud Options)</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            If you prefer managed convenience over local custody, Copilot offers an Apple-only paid subscription syncing via
                            iCloud with required third-party bank aggregation; Monarch Money delivers household collaboration and investment
                            dashboards on a paid subscription cloud platform; and Lunch Money targets developers with a web API,
                            multi-currency support, and a paid subscription. None match the zero-server custody of local-first or
                            self-hosted software.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>5. Local Spreadsheets</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Offline spreadsheets in LibreOffice Calc or Apple Numbers give unmatched formula flexibility at zero
                            subscription cost, though manual entry, lack of mobile capture, and formula fragility make them tiring for daily
                            expense tracking.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Step-by-Step Guide: Migrating Away from YNAB</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList ordered>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Export your YNAB archive:</strong> In YNAB on the web, open your budget menu, go to Settings, and
                                click Export Budget to download the ZIP containing your register and budget CSV files.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Decide between full history or a clean start:</strong> Importing your register CSV preserves
                                historical trends, while starting fresh with current account balances and sinking-fund targets takes five
                                minutes and drops old clutter.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Map accounts, budgets, and recurring bills:</strong> Recreate your checking, savings, and credit
                                accounts, set up your budget cycle and rollover rules, and log recurring subscriptions so future totals stay
                                accurate.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Run parallel for one budget cycle:</strong> Track spending in both tools for a few weeks to verify
                                balances match before canceling your YNAB subscription and revoking bank-aggregator connections.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <BlogArticleProse>
                        <Trans>
                            Coming from another retired tracker? Read our{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/mint-shutdown-private-alternative`}
                            >
                                guide to private alternatives after Mint’s shutdown
                            </Link>{' '}
                            or review{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/open-source-budgeting-transparency`}
                            >
                                why inspectable source code matters
                            </Link>
                            .
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Frequently Asked Questions</Trans>
                    </BlogArticleHeading>

                    <BlogFaqSection locale={lang}>
                        <BlogFaqItem question={<Trans>What is the best free YNAB alternative for privacy?</Trans>}>
                            <Trans>
                                Budgie is free with no subscription on iOS and Android and keeps your PIN-encrypted ledger on your own
                                device. Actual Budget and Firefly III are also free, open-source choices if you prefer running a self-hosted
                                web app on your own hardware.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Which YNAB alternative works best natively on mobile phones?</Trans>}>
                            <Trans>
                                Budgie is built natively for phones on both iOS and Android, featuring offline voice entry, on-device
                                receipt scanning, Apple Pay Shortcuts, and Siri budget questions. Self-hosted options like Actual Budget and
                                Firefly III prioritize browser interfaces over mobile-native capture.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Can I import my YNAB CSV export into Budgie?</Trans>}>
                            <Trans>
                                Yes. Extract the register CSV from YNAB’s export ZIP and map date, merchant, amount, and account columns in
                                Budgie’s CSV importer, or start cleanly with current balances and import bank statements directly.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>How does Budgie handle shared household budgets without a company server?</Trans>}>
                            <Trans>
                                On iOS, Budgie supports Family Sharing for chosen accounts and budgets through your own Apple iCloud,
                                end-to-end encrypted with Apple’s Advanced Data Protection—so partners stay synced without a third-party
                                vendor holding household records.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Is manual or statement-based budgeting realistic without aggregator sync?</Trans>}>
                            <Trans>
                                Yes. With on-device receipt scanning, offline voice entry, Apple Pay Shortcuts, direct Monobank and EU
                                Enable Banking sync where supported, and quick CSV/PDF/Excel imports elsewhere, keeping balances current
                                takes only a few minutes a week.
                            </Trans>
                        </BlogFaqItem>
                    </BlogFaqSection>
                </BlogArticleSection>
            </BlogArticleContent>
        </BlogArticlePageShell>
    );
}
