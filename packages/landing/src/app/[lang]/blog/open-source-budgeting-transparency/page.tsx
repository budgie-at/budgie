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

export default async function OpenSourceBudgetingTransparencyArticle(props: PageLangParam) {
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
                        <Trans>Source-Available Budgeting &amp; Verifiable Privacy</Trans>
                    </BlogBreadcrumbCurrent>
                </BlogBreadcrumbs>

                <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight mb-6">
                    <Trans>Source-Available Budgeting &amp; Verifiable Privacy</Trans>
                </h1>

                <p className="text-lg md:text-xl text-muted-foreground mb-6">
                    <Trans>
                        Why closed-source finance apps ask for blind trust, how to evaluate public repositories, and how source-available
                        licensing protects user verification.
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
                                <Trans>source-available</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>transparency</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>budgeting</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>security</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>privacy</Trans>
                            </Badge>
                        </>
                    }
                />
            </BlogArticleHero>

            <BlogArticleContent>
                <BlogArticleSection>
                    <BlogArticleProse>
                        <Trans>
                            Public-source budgeting tools let anyone verify how an app stores, encrypts, and transmits financial data
                            instead of relying on marketing copy. While open-source projects such as Actual Budget and Firefly III publish
                            under OSI-approved licenses, Budgie publishes its code as{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/open-source`}>
                                source-available software under the O’Saasy license
                            </Link>
                            —giving security researchers and users full visibility to inspect every line while sustaining a free, ad-free
                            mobile app on iOS and Android.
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
                                <strong>Legal policies cannot replace code inspection:</strong> Closed-source trackers ask you to trust
                                claims about encryption and zero tracking with no technical way to verify them.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Source-available differs from open source:</strong> Both let you read and audit the repository;
                                O’Saasy source-available reserves commercial hosted resale so the official app stays free without ads.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Non-programmers can still audit projects:</strong> Issue trackers, release cadence, dependency
                                advisories, and community network checks reveal far more than store descriptions.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Verifiable local safeguards:</strong> Inspecting Budgie confirms PIN-encrypted on-device storage,{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/features/biometric-authentication`}
                                >
                                    biometric lock
                                </Link>
                                , screenshot protection, and zero analytics SDKs.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Why Closed-Source Finance Apps Are Black Boxes</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            When a proprietary expense tracker promises “bank-grade security,” you cannot confirm what happens after you tap
                            Save. Behind a polished interface, closed binaries frequently embed third-party analytics trackers, crash
                            reporters that capture screen state, or silent background sync workers sending merchant descriptions to external
                            servers.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            A privacy policy is written to satisfy lawyers, not to serve as an engineering audit. As we explore in{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/cloud-budgeting-privacy-risks`}
                            >
                                our guide to cloud budgeting privacy risks
                            </Link>
                            , opacity also makes security weaknesses harder to spot—bugs stay hidden until an incident forces a disclosure.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Security by Design Instead of Obscurity</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Sound cryptography and access controls never depend on hiding the source code. Exposing the implementation
                            forces engineers to assume hostile scrutiny from day one: no hardcoded secret keys, no silent telemetry
                            endpoints, and no fragile shortcuts concealed behind compiled binaries.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Source-Available vs. Open Source: Why the License Matters</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            People often lump every public repository under “open source,” yet license distinctions matter—especially when
                            choosing a tool you plan to use for years.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>OSI open-source projects (such as Actual Budget, Firefly III, and GnuCash):</strong> Anyone may
                                inspect, modify, redistribute, or launch a competing commercial cloud service directly from the project’s
                                codebase.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Budgie’s O’Saasy source-available license:</strong> Every line of the mobile app and supporting
                                packages is public. You can read the code, verify privacy behavior, report issues, modify it for personal
                                use, and build it yourself—while hosted commercial competition is reserved so Budgie remains free to use
                                without paywalls, ads, or data brokering.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <BlogArticleProse>
                        <Trans>
                            For an individual checking whether an expense tracker secretly phones home, both models offer the same core
                            protection: full code auditability and long-term escape from vendor lock-in.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>How Non-Developers Can Audit a Public Finance App</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            You do not need to write code to check whether a transparent budgeting project takes security seriously. Four
                            public signals tell most of the story:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>1. Watch Issue Responses and Changelogs</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Browse open issues and release notes. Responsive maintainers explain trade-offs openly, acknowledge edge cases
                            around currency precision or sync failures, and treat privacy questions with clear technical answers rather than
                            vague reassurance.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>2. Check Outbound Network Behavior</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Independent developers and security testers regularly inspect public repositories for analytics packages, ad
                            SDKs, and unexpected network calls. Reading those community discussions quickly reveals whether an app stays
                            truly quiet offline.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>3. Inspect Dependency Hygiene</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Every modern app relies on external packages. Public dependency graphs and security advisories show whether the
                            team keeps dependencies patched or leaves known vulnerabilities unresolved.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>4. Confirm Clean Data Exit</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Real transparency includes data portability. Verify that the app exports complete records in standard CSV and
                            portable backup formats before you commit months of history.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>5. Verify Permissions Against Real Behavior</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Check what hardware permissions an app requests on iOS or Android and compare them against documented features.
                            Camera access should correspond strictly to on-device receipt scanning, microphone access only to offline voice
                            entry, and background network activity only to user-configured bank sync, exchange rate updates, or optional
                            iCloud replication—never silent tracking or advertising identifiers.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>6. Look for Coordinated Security Disclosure</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Trustworthy maintainers publish clear instructions for reporting vulnerabilities privately so bugs get patched
                            before public write-ups expose users. A public changelog and responsive security policy signal a project built
                            for long-term custody rather than quick growth metrics.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>What You Can Verify Inside Budgie’s Codebase</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Because Budgie’s repository is public, anyone can verify the exact privacy guarantees across storage, sync, and
                            device protection:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Zero telemetry or vendor database:</strong> No analytics SDKs, no crash-dump uploads of financial
                                screens, and no Budgie server receiving your ledger.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>PIN-encrypted local storage and screen defenses:</strong> Setting a{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/pin-app-lock`}>
                                    PIN lock
                                </Link>{' '}
                                encrypts your on-device database, backed by Face ID / Touch ID / fingerprint unlock and{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/features/screenshot-protection`}
                                >
                                    screenshot protection
                                </Link>
                                —read more on our{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/security`}>
                                    security page
                                </Link>
                                .
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Direct bank connections and local imports:</strong> Monobank tokens, EU banks through your own
                                Enable Banking app, and Binance read-only keys communicate straight from your phone; CSV, Erste Bank George
                                PDF, PrivatBank Privat24 Excel, and Inzhur imports parse completely offline.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>On-device AI and voice processing:</strong> Category, tag, and transaction suggestions, receipt
                                scanning, and offline voice entry never ship audio or spending logs to external AI providers—detailed in our{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/blog/on-device-ai-budget-app-explainer`}
                                >
                                    on-device AI explainer
                                </Link>
                                .
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Encrypted iOS sync and portable exports:</strong> Optional iCloud backup, automatic iPhone/iPad
                                sync, and Family Sharing stay end-to-end encrypted with Apple’s Advanced Data Protection, alongside anytime{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/data-export`}>
                                    CSV export
                                </Link>{' '}
                                and full database backups.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Transparent Personal Finance Tools Compared</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Depending on whether you want a mobile-native experience or a self-hosted web dashboard, several transparent
                            tools stand out—see our broader{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/blog/ynab-alternatives-privacy`}>
                                privacy-focused YNAB alternatives comparison
                            </Link>{' '}
                            for migration details:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Actual Budget (open source):</strong> Desktop and web envelope budgeting that you can run locally or
                                self-host on your own server.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Firefly III (open source):</strong> Feature-rich self-hosted web manager geared toward technical
                                users comfortable running Docker and server backups.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>GnuCash (open source):</strong> Long-standing desktop accounting software suited for structured
                                personal and small-business ledgers.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Budgie (source-available):</strong> Built specifically for{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/features/self-hosted-finance-app-mobile`}
                                >
                                    mobile-first offline tracking without managing a server
                                </Link>
                                , available free on iOS and Android with optional iCloud sync on iOS.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <BlogArticleProse>
                        <Trans>
                            Explore our{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/privacy`}>
                                privacy principles
                            </Link>{' '}
                            or dive into{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/local-first-movement-developers`}
                            >
                                how local-first engineering works
                            </Link>{' '}
                            to see how source transparency and device custody fit together.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Frequently Asked Questions</Trans>
                    </BlogArticleHeading>

                    <BlogFaqSection locale={lang}>
                        <BlogFaqItem
                            question={<Trans>Why does Budgie use the O’Saasy source-available license instead of MIT or GPL?</Trans>}
                        >
                            <Trans>
                                O’Saasy keeps the entire codebase public for reading, auditing, personal modification, and community
                                contributions while preventing third parties from wrapping the exact code into a competing hosted SaaS. That
                                lets Budgie stay free for individuals without subscriptions, ads, or data monetization.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Does public source code make an app easier for attackers to exploit?</Trans>}>
                            <Trans>
                                No. Attackers regularly reverse-engineer closed binaries anyway, whereas public code allows independent
                                security researchers to spot and report flaws before they are abused. Strong encryption and local storage do
                                not rely on secret source code.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Is Budgie completely free, or is there a paid tier?</Trans>}>
                            <Trans>
                                Budgie is free to use on iOS and Android with no subscription and no paywall. Because computation and
                                storage happen on your phone rather than a vendor cloud, there are no per-user server bills to pass on.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>How can I be sure Budgie does not upload my transactions?</Trans>}>
                            <Trans>
                                You can inspect the source code directly in the public repository to confirm there are no Budgie backend
                                transaction servers and no hidden analytics SDKs. Optional network features—such as direct bank tokens or
                                iOS iCloud sync—connect straight from your device under your control.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>What happens to my records if I ever want to switch apps?</Trans>}>
                            <Trans>
                                You own your database from day one. Export your transactions to standard CSV files or save a full local
                                database backup whenever you wish, with zero vendor lock-in.
                            </Trans>
                        </BlogFaqItem>
                    </BlogFaqSection>
                </BlogArticleSection>
            </BlogArticleContent>
        </BlogArticlePageShell>
    );
}
