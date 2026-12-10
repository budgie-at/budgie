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

export default async function CloudBudgetingPrivacyRisksArticle(props: PageLangParam) {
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
                        <Trans>Cloud Budgeting Privacy Risks &amp; Safer Alternatives</Trans>
                    </BlogBreadcrumbCurrent>
                </BlogBreadcrumbs>

                <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight mb-6">
                    <Trans>Cloud Budgeting Privacy Risks &amp; Safer Alternatives</Trans>
                </h1>

                <p className="text-lg md:text-xl text-muted-foreground mb-6">
                    <Trans>
                        How cloud budgeting apps route your transaction history through bank aggregators, and how an offline-first
                        architecture eliminates server-side exposure.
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
                                <Trans>privacy</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>security</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>cloud risks</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>financial data</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>data protection</Trans>
                            </Badge>
                        </>
                    }
                />
            </BlogArticleHero>

            <BlogArticleContent>
                <BlogArticleSection>
                    <BlogArticleProse>
                        <Trans>
                            Cloud budgeting apps create serious privacy risk because your transaction history rarely stays inside one app.
                            When you link a bank account, your purchases, balances, and income flow through third-party bank aggregators
                            onto remote vendor servers you do not control. Those copies can persist inside analytics pipelines, backup
                            archives, and corporate acquisitions long after you leave—whereas{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/privacy`}>
                                privacy-first offline tracking
                            </Link>{' '}
                            keeps your ledger exclusively on your own device.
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
                                <strong>Multiple hidden data holders:</strong> Connecting a bank to a cloud tracker copies your records to
                                both the aggregator and the app vendor, expanding the breach surface.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Free cloud tiers monetize context:</strong> Ad-funded and referral-driven apps rely on spending
                                profiles to pitch credit cards, loans, and partner offers.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Disconnecting does not always purge history:</strong> Deleting a budgeting account leaves your
                                relationship with an upstream data aggregator intact unless you revoke and purge both separately.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Direct sync and imports avoid middlemen:</strong>{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/bank-sync`}>
                                    Direct bank connections
                                </Link>{' '}
                                and local statement imports pull transactions straight to your phone without a vendor server in between.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>On-device custody survives shutdowns:</strong> Storing your ledger in a PIN-encrypted local database
                                removes corporate acquisition and sunsetting risks.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Why Cloud Expense Trackers Collect So Much Data</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Your ledger is an unusually detailed biography. Merchant names, timestamps, amounts, recurring transfers, and
                            balances reveal where you live, when you travel, which pharmacies or clinics you visit, and how tightly your
                            paycheck covers rent. Maintaining cloud infrastructure, support staff, and bank-feed licenses costs real money,
                            so every cloud finance company has to fund those servers somehow.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>Across the cloud budgeting industry, four revenue and data patterns appear repeatedly:</Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Financial product referrals:</strong> Free or low-cost trackers recommend credit cards, personal
                                loans, refinancing, or insurance tailored to your debt load and cash flow, collecting affiliate payouts when
                                you apply.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Market intelligence panels:</strong> Aggregated or de-identified transaction feeds help hedge funds,
                                retailers, and advertisers track consumer demand—yet spending patterns remain remarkably easy to re-identify
                                when joined with location or merchant timing.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Secondary underwriting products:</strong> Upstream bank-feed providers often build separate
                                identity, cash-flow scoring, and income-verification services for landlords and lenders on top of the pipes
                                that power consumer budgeting apps.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Cloud AI training and telemetry:</strong> Sending unredacted merchant strings to remote AI services
                                for categorization logs sensitive purchase histories outside your control.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <BlogArticleSubheading>
                        <Trans>The Hidden Supply Chain Behind One Bank Link</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            A single bank connection rarely stays between you and the budgeting app. Your data typically passes from your
                            bank into a third-party data aggregator’s warehouse, moves to the budgeting vendor’s application servers, and
                            then replicates into search indexes, notification workers, crash-analytics tools, and remote backups. Each hop
                            introduces another set of employees, sub-processors, and retention schedules.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Three Ways Cloud Apps Access Your Bank—and Their Risks</Trans>
                    </BlogArticleHeading>

                    <BlogArticleSubheading>
                        <Trans>1. Third-Party Data Aggregators</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Most mainstream cloud trackers rely on intermediary data aggregators to pull balances, full transaction
                            histories, account owner names, phone numbers, investment holdings, and loan terms. Even when an app only asks
                            for recent card spending, the aggregator frequently ingests far broader account profiles under its own privacy
                            policy—acting as an independent data controller rather than a passive cable.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>2. Credential-Based Screen Scraping</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            When a bank lacks an official integration, legacy connectors fall back to automated logins that read web pages
                            on your behalf. That forces a remote server to store or replay your banking username and password, creating
                            full-account exposure that can violate bank terms of service and bypass read-only safeguards.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>3. Persistent Cloud Tokens</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Regulated open-banking permissions are far safer than password scraping because they avoid raw credential
                            storage. Still, when an intermediary service holds your refresh tokens on a central server, silent background
                            polling continues until you manually hunt down and revoke access both in the app and inside your bank’s security
                            settings.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Why Centralized Storage Fails Over Time</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Even reputable cloud vendors face structural hazards that local software never encounters. Centralizing
                            financial records across millions of households creates three recurring failure modes:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Insider and sub-processor exposure:</strong> External hackers are not the only threat. Authorized
                                employees, contractors, or support tools with database access can download reports or expose sensitive
                                customer records without breaking a single firewall.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Acquisitions and policy drift:</strong> You sign up under one founder’s privacy pledge, then the
                                company is acquired or pivots toward monetization. Updated terms of service quietly expand how historical
                                transaction logs can be merged and shared.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Service shutdowns and lock-in:</strong> As covered in our{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/blog/mint-shutdown-private-alternative`}
                                >
                                    post-Mint durability guide
                                </Link>
                                , corporate priorities shift overnight. When a cloud product sunsets, users scramble to export years of
                                history before servers go dark, while archive retention remains opaque.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>A Practical Checklist to Audit Any Budgeting App</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Before trusting an app with years of card statements and cash balances, run through four quick architectural
                            checks:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Custody &amp; Encryption</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Where is the primary database?</strong> Prefer apps where your phone holds the canonical ledger
                                rather than a remote server holding keys it can decrypt at will.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Is an account required?</strong> Requiring an email login for a single-user budget tracker is a
                                signal that your activity is tied to a cloud profile.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <BlogArticleSubheading>
                        <Trans>Bank Access &amp; Deletion</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Are bank links optional?</strong> You should be able to use manual entry, voice capture, or local
                                file imports without handing credentials to a data aggregator.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Can you leave cleanly?</strong> Look for standard CSV exports and full portable backups, plus
                                verifiable source code—covered in our{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/blog/open-source-budgeting-transparency`}
                                >
                                    source-available transparency guide
                                </Link>
                                .
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>How Offline-First Architecture Eliminates the Attack Surface</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Moving computation and storage onto your own hardware removes the central server target altogether. In an{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/offline-first`}>
                                offline-first budgeting app
                            </Link>{' '}
                            like Budgie, there is no Budgie account, no Budgie database holding your spending, and no paid subscription
                            subsidizing server farms.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>PIN-encrypted local database on iOS and Android:</strong> Setting a{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/pin-app-lock`}>
                                    PIN lock
                                </Link>{' '}
                                encrypts your on-device database alongside Face ID, Touch ID, or fingerprint unlock and{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/features/screenshot-protection`}
                                >
                                    screenshot protection
                                </Link>
                                .
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Direct bank sync without middlemen:</strong> Connect Monobank with your own{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/monobank-sync`}>
                                    Monobank personal API token
                                </Link>
                                , sync EU banks such as N26 and Trade Republic through{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/eu-bank-sync`}>
                                    your own Enable Banking app
                                </Link>
                                , or connect Binance read-only—straight from your phone.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Offline file imports for every other bank:</strong> Import{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/csv-import`}>
                                    CSV statements
                                </Link>
                                , Erste Bank George PDFs, PrivatBank Privat24 Excel exports, or Inzhur fund statements completely on-device.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Private sync and sharing on iOS:</strong> Optional iCloud backup, automatic iPhone/iPad sync, and
                                Family Sharing for chosen accounts and budgets stay end-to-end encrypted with Apple’s Advanced Data
                                Protection.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <BlogArticleProse>
                        <Trans>
                            If you want to understand the engineering behind device-owned software, read{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/local-first-movement-developers`}
                            >
                                why developers are building local-first apps
                            </Link>{' '}
                            or review our{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/security`}>
                                security architecture overview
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
                        <BlogFaqItem question={<Trans>Are cloud budgeting apps legally allowed to share spending data?</Trans>}>
                            <Trans>
                                Often yes, depending on the terms you accept at signup. Many cloud services rely on broad privacy clauses
                                allowing anonymized, aggregated, or partner-shared insights unless regional laws such as GDPR restrict
                                secondary processing.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Does deleting a cloud budgeting app remove my data from bank aggregators?</Trans>}>
                            <Trans>
                                Not automatically. Because third-party data aggregators operate as separate entities, you typically need to
                                revoke access inside your bank’s security portal and submit a deletion request directly to the aggregator.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>What does end-to-end encryption mean compared to standard cloud encryption?</Trans>}>
                            <Trans>
                                Most cloud trackers encrypt data in transit and on disk while keeping the decryption keys themselves,
                                meaning employees or legal requests can still read your records. With true end-to-end encryption—such as iOS
                                iCloud under Apple’s Advanced Data Protection—only your devices hold the keys.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>How does Budgie sync banks without a central server?</Trans>}>
                            <Trans>
                                For Monobank, EU banks via your own Enable Banking app, and Binance read-only access, your phone stores your
                                access credentials inside your PIN-encrypted local database and fetches transactions directly. For all other
                                banks, on-device CSV, Excel, and PDF imports keep every file local.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>What happens to my budget history if Budgie stops updating?</Trans>}>
                            <Trans>
                                Because your transactions reside on your device and optionally in your own iCloud, the app keeps working
                                regardless of any server. You can export your entire history as CSV or a full database backup at any time.
                            </Trans>
                        </BlogFaqItem>
                    </BlogFaqSection>
                </BlogArticleSection>
            </BlogArticleContent>
        </BlogArticlePageShell>
    );
}
