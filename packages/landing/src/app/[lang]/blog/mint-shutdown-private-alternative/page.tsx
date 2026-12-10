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

export default async function MintShutdownPrivateAlternativePage(props: PageLangParam) {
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
                        <Trans>Private Offline Mint Alternatives (2026 Guide)</Trans>
                    </BlogBreadcrumbCurrent>
                </BlogBreadcrumbs>

                <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight mb-6">
                    <Trans>Private Offline Mint Alternatives (2026 Guide)</Trans>
                </h1>

                <p className="text-lg md:text-xl text-muted-foreground mb-6">
                    <Trans>
                        Why moving from Mint to another cloud tracker repeats the same shutdown risk, and how to switch to a free,
                        offline-first app you actually control.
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
                                <Trans>mint alternatives</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>offline-first</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>privacy</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>on-device</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>cloud shutdown</Trans>
                            </Badge>
                        </>
                    }
                />
            </BlogArticleHero>

            <BlogArticleContent>
                <BlogArticleSection>
                    <BlogArticleProse>
                        <Trans>
                            After Intuit shut down Mint in March 2024, replacing it with another ad-funded or subscription cloud app leaves
                            your financial history exposed to the exact same corporate sunsetting, pricing pivots, and third-party
                            aggregator leaks. A genuinely durable Mint alternative stores your ledger in a PIN-encrypted local database on
                            your own device, requires no vendor account, and connects to banks or imports statements directly—giving you an{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/offline-first`}>
                                offline-first tracker that keeps working regardless of any company
                            </Link>
                            .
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
                                <strong>Mint’s closure was structural:</strong> Ad-supported cloud aggregators survive only while
                                cross-selling financial products outweighs maintenance costs.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Cloud replacements repeat the gamble:</strong> Venture-backed apps raise subscription prices, sunset
                                free tiers, or get acquired just as Mint did.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>True durability means local custody:</strong> Your transactions live on your phone on iOS and
                                Android, backed up on iOS in your own end-to-end encrypted iCloud rather than a vendor server.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Every Mint workflow works offline:</strong> Net worth tracking,{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/features/ai-auto-categorization`}
                                >
                                    on-device AI categorization
                                </Link>
                                , budgets, recurring bill calendars, and{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/receipt-scanning`}>
                                    receipt scanning
                                </Link>{' '}
                                run locally with zero subscription fees.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>What Mint Taught Us About Cloud Finance Apps</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Mint was free because lead-generation offers for credit cards, loans, and insurance funded its bank connections
                            and servers. When corporate priorities shifted toward Credit Karma, bank feeds degraded, long-time budgeting
                            features stagnated, and users were pushed toward a product built primarily around credit offers rather than
                            everyday expense clarity.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Jumping from Mint to another centralized tracker—whether funded by venture capital or subscriptions—keeps three
                            risks alive: vendor shutdowns, upstream third-party aggregator breaches, and silent policy changes. For the full
                            privacy breakdown behind bank aggregation, read{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/cloud-budgeting-privacy-risks`}
                            >
                                why cloud budgeting apps carry hidden privacy risks
                            </Link>
                            .
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Five Tests for a Mint Replacement That Lasts Decades</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Before investing time organizing categories and net worth accounts again, check whether a candidate passes five
                            durability tests:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>On-device primary storage:</strong> Your financial history lives on your hardware, encrypted when
                                you set a PIN, rather than sitting on someone else’s servers.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Zero account dependency:</strong> You can open the app and record spending immediately without
                                registering an email or maintaining an active subscription.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Inspectable source code:</strong> Source-available or open-source repositories let independent
                                reviewers verify that transactions never leave your control.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>User-owned sync and backups:</strong> On iOS, sync across iPhone, iPad, and family members uses your
                                own Apple iCloud (end-to-end encrypted under Advanced Data Protection), paired with manual{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/database-backup`}>
                                    full database backups
                                </Link>
                                .
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Standard CSV exports:</strong> Leaving should always be painless—export your full ledger to CSV
                                whenever you want to analyze data in a spreadsheet or move elsewhere.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Replacing Mint’s Core Features Offline with Budgie</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            People relied on Mint because it unified accounts, categories, bills, and net worth in one place. Budgie
                            delivers those workflows on iOS and Android—free, with no paywall and no Budgie server holding your data:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>All Accounts &amp; Multi-Currency Net Worth</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Track checking accounts, cash, savings jars, debts, installments, and investments inside a unified{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/net-worth-tracker`}>
                                net worth overview
                            </Link>
                            . Budgie handles{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/multi-currency`}>
                                multi-currency balances with historical exchange rates
                            </Link>
                            —ideal for travelers or households managing multiple currencies, as shown in our{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/uah-eur-budget-ukrainians-in-eu`}
                            >
                                multi-currency budgeting guide
                            </Link>
                            . You can also inspect how{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/historical-exchange-rates-budget-analytics`}
                            >
                                historical exchange rates keep analytics accurate
                            </Link>{' '}
                            when your base currency shifts over time.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Debt, Installments, and Shared Loans</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Many former Mint users also relied on one screen to track money owed to friends or split installment purchases.
                            Budgie includes dedicated{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/blog/pay-in-parts-purchases`}>
                                installment tracking
                            </Link>{' '}
                            and{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/track-money-you-lent-and-borrowed`}
                            >
                                lent-and-borrowed debt tracking
                            </Link>{' '}
                            so repayments stay separate from everyday grocery or travel spending.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Budgets, Safe-to-Spend, and Recurring Bills</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Configure weekly, biweekly, monthly, or yearly budgets with optional rollover, daily safe-to-spend guidance,
                            sinking funds, event budgets, runway forecasts, and a recurring payments calendar that flags upcoming bills
                            before due dates arrive. Unlike rigid ad-funded dashboards, your budget periods adjust to how you actually get
                            paid—whether biweekly paychecks, monthly retainers, or short-term trip budgets.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Fast On-Device Capture &amp; Smart Categorization</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Snap paper receipts with on-device receipt scanning, speak batches of purchases using offline voice entry,
                            automate card taps via{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/apple-pay-shortcuts-instructions`}
                            >
                                Apple Pay Shortcuts
                            </Link>
                            , or ask Siri budget questions. Category, tag, and merchant suggestions run locally on your phone without
                            shipping spending data to cloud AI APIs.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Direct Bank Sync &amp; Local Statement Imports</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Connect Monobank directly with your personal API token, sync EU banks such as N26 and Trade Republic via your
                            own Enable Banking app, or link Binance read-only—all straight from your phone. Any other bank works cleanly
                            through offline{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/csv-import`}>
                                CSV import
                            </Link>
                            , Erste Bank George PDF import, PrivatBank Privat24 Excel import, or Inzhur fund import.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>How to Migrate Your Mint History in Five Steps</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList ordered>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Collect your exports or bank statements:</strong> Locate your archived Mint CSV export—or download
                                fresh CSV, Excel, or PDF statements directly from your bank’s website for the past year.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Create matching accounts:</strong> Add each checking, credit, savings, or cash account in Budgie
                                with its native currency.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Import transactions on-device:</strong> Open Budgie’s CSV, Excel, or PDF importer, map date,
                                description, and amount columns once, and import non-overlapping date ranges to avoid duplicates.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Refine categories and recurring bills:</strong> Review on-device category suggestions, create quick
                                rules for frequent merchants, and schedule recurring bills.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Lock down your ledger:</strong> Enable a PIN to encrypt your local database, turn on Face ID / Touch
                                ID / fingerprint lock and screenshot protection, and enable iCloud backup on iOS or save a local backup
                                file.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <BlogArticleProse>
                        <Trans>
                            Comparing other post-Mint tools too? Check our{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/blog/ynab-alternatives-privacy`}>
                                2026 comparison of privacy-focused budgeting apps
                            </Link>
                            . If you have years of cluttered Mint categories, consider using the move as a clean reset: keep your archived
                            Mint CSV safely on disk for tax or historical lookups, and import only the past twelve months into Budgie
                            alongside a simplified set of categories and primary tags.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            That lighter approach avoids dragging obsolete merchant names forward while giving on-device categorization a
                            clean foundation from day one—and you can always export your updated ledger back to CSV whenever needed.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Frequently Asked Questions</Trans>
                    </BlogArticleHeading>

                    <BlogFaqSection locale={lang}>
                        <BlogFaqItem question={<Trans>Is Budgie really free after Mint shut down, or will a paywall appear later?</Trans>}>
                            <Trans>
                                Budgie is free to use on iOS and Android with no subscription and no paywall. Because your phone stores your
                                database and runs categorization locally, there are no per-user cloud hosting expenses forcing paid tiers or
                                ad monetization.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Can I still import my old Mint CSV file?</Trans>}>
                            <Trans>
                                Yes. If you exported your Mint transactions as CSV before the shutdown, you can map its date, merchant,
                                amount, and category columns inside Budgie’s on-device CSV importer in minutes.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>What if my bank does not support direct sync in Budgie?</Trans>}>
                            <Trans>
                                You never have to hand bank passwords to a third-party data aggregator. Download CSV statements from any
                                bank—or Erste Bank George PDFs and PrivatBank Privat24 Excel files—and import them locally, or log daily
                                purchases via receipt scanning, voice entry, or Apple Pay Shortcuts.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Does Budgie sync between my iPhone and iPad?</Trans>}>
                            <Trans>
                                Yes. On iOS, optional iCloud sync keeps your iPhone and iPad updated automatically and supports Family
                                Sharing for chosen accounts and budgets, end-to-end encrypted with Apple’s Advanced Data Protection.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>What happens if Budgie ever shuts down like Mint did?</Trans>}>
                            <Trans>
                                Your app keeps working because there is no Budgie server to turn off. Every transaction remains in your
                                PIN-encrypted local database (and your own iCloud on iOS), and you can export full CSVs or database backups
                                anytime.
                            </Trans>
                        </BlogFaqItem>
                    </BlogFaqSection>
                </BlogArticleSection>
            </BlogArticleContent>
        </BlogArticlePageShell>
    );
}
