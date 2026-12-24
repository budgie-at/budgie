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

export default async function LocalFirstMovementDevelopersArticle(props: PageLangParam) {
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
                        <Trans>Local-First Apps: Why Developers Build Offline</Trans>
                    </BlogBreadcrumbCurrent>
                </BlogBreadcrumbs>

                <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight mb-6">
                    <Trans>Local-First Apps: Why Developers Build Offline</Trans>
                </h1>

                <p className="text-lg md:text-xl text-muted-foreground mb-6">
                    <Trans>
                        How local-first engineering, CRDTs, and user-owned sync turn fragile cloud apps into instant, offline-capable tools
                        where users keep full custody.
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
                                <Trans>local-first</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>offline-first</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>CRDTs</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>sync engines</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>software architecture</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>privacy</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>developers</Trans>
                            </Badge>
                        </>
                    }
                />
            </BlogArticleHero>

            <BlogArticleContent>
                <BlogArticleSection>
                    <BlogArticleProse>
                        <Trans>
                            Local-first software keeps the authoritative copy of your data on your own device instead of a remote server.
                            Every read and write executes against local storage at disk speed, while network sync runs optionally in the
                            background when connectivity exists. Unlike thin cloud clients that freeze on spotty Wi-Fi, an{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/offline-first`}>
                                offline-first architecture
                            </Link>{' '}
                            delivers zero-spinner responsiveness, permanent data custody, and privacy built directly into the engineering
                            model.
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
                                <strong>Device as source of truth:</strong> Local-first treats your phone or computer as canonical, not a
                                temporary cache waiting for server permission.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Conflict-free merging:</strong> CRDTs and modern sync engines let multiple devices edit offline and
                                converge deterministically once reconnected.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Lower operational drag:</strong> Moving computation and storage to user hardware removes massive
                                cloud database bills and server breach liabilities.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Ideal fit for personal finance:</strong> Financial records demand sub-second entry, flight-mode
                                reliability, multi-decade longevity, and zero third-party snooping.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>On-device intelligence works offline too:</strong>{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/ai-features`}>
                                    Local AI categorization, voice entry, and receipt scanning
                                </Link>{' '}
                                pair naturally with local-first storage.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Cloud-First vs. Offline-Capable vs. Local-First</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Engineers often mix up offline caching with true local-first design, yet the distinction determines who holds
                            authority when a network link drops or a company shuts down:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Cloud-first web and SaaS tools:</strong> Remote servers own the canonical ledger. Your device
                                renders a viewport over API responses; without a signal, editing stalls or fails completely.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Offline-capable caches:</strong> The client queues local writes temporarily, but the server remains
                                referee. Extended offline sessions risk rejected merges, stale permissions, or vanished drafts.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Local-first software:</strong> Your local storage is authoritative at all times. You can add,
                                search, filter, and export indefinitely in airplane mode, and sync replicates state across your own devices
                                without surrendering custody.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <BlogArticleProse>
                        <Trans>
                            In 2019, researchers at Ink &amp; Switch framed seven core ideals for this model: zero-latency feedback,
                            multi-device continuity, optional networking, smooth collaboration, multi-decade longevity, default privacy, and
                            true user ownership.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>The Engineering Toolkit: CRDTs and Sync Engines</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Under the CAP theorem, mobile devices experience network partitions constantly—subways, basements, flights,
                            roaming borders. Choosing availability over central server locks means two devices might edit the same budget
                            simultaneously and reconcile afterward without human intervention.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Conflict-Free Replicated Data Types (CRDTs)</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            CRDTs make concurrent edits mathematically commutative: regardless of arrival order, every replica converges to
                            an identical state. Common primitives include increment/decrement counters that sum per-replica deltas,
                            observed-remove sets that track element additions and tombstones explicitly, last-writer-wins registers using
                            logical clocks for scalar properties, and ordered sequence arrays for collaborative text.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Sync Engines and Delta Propagation</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            While CRDTs define merge semantics, a sync engine handles change detection, compact delta packaging, transport
                            between replicas, causal ordering, and durable persistence. Tooling across Yjs, Automerge, Replicache, and
                            PowerSync has matured enough that small teams can ship responsive local-first products without inventing
                            distributed consensus protocols from scratch.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Designing Deterministic Ledgers Without Central Locks</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Financial software introduces edge cases that generic document editors never encounter. Re-importing a bank
                            statement or running a direct bank sync from two devices must never create duplicate expenses, and splitting a
                            dinner across categories or tracking multi-currency transfers cannot drift by a cent during merges. Local-first
                            finance apps solve this by pairing stable deterministic transaction identifiers with immutable currency-scaled
                            amounts and explicit conflict-safe sync records—keeping totals exact even after weeks offline.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Why Developers Are Shifting Away from Pure Cloud Stacks</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Sub-millisecond UI speed:</strong> Filtering ten years of transactions or generating monthly charts
                                finishes in local memory without waiting on network round-trips or cold serverless workers.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Zero-margin scaling economics:</strong> Because user hardware runs the database and queries, adding
                                ten thousand new users does not multiply server bills—making free, ad-free software viable without venture
                                burn.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Privacy by construction:</strong> As detailed in our{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/blog/cloud-budgeting-privacy-risks`}
                                >
                                    analysis of cloud budgeting privacy risks
                                </Link>
                                , data that never enters a central warehouse cannot be leaked by an employee or sold during an acquisition.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Longevity beyond vendor lifespans:</strong> Software should never hold your history hostage. Local
                                files and standard exports remain readable even if a developer moves on.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Why Personal Finance Is the Defining Use Case</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Real-time multiplayer whiteboards like Figma or team trackers like Linear proved local-first speed in
                            collaborative work. Personal finance makes an even stronger case: you capture coffee purchases on the street,
                            check safe-to-spend balances while traveling without roaming data, and accumulate multi-year ledgers whose
                            sensitivity rivals medical records.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Most budgets only need to sync across your own phone, tablet, and partner’s device—never across strangers in a
                            public cloud. Keeping the primary copy local removes the central database target while preserving instant UX.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Practical developer workflows also benefit from treating local storage as primary from day one: data format
                            upgrades run locally during app startup, user-triggered{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/budget-planning`}>
                                budget calculations and runway projections
                            </Link>{' '}
                            evaluate synchronously in memory, and zero network dependencies keep test suites fast and deterministic.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>How Budgie Implements Local-First in Production</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Budgie applies local-first architecture across both iOS and Android without requiring accounts, subscriptions,
                            or remote transaction storage:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>PIN-encrypted on-device database:</strong> Accounts, budgets, sinking funds, and multi-currency
                                transactions live on your phone and encrypt the moment you configure a PIN.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>User-owned Apple cloud replication:</strong> On iOS, optional{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/icloud-sync`}>
                                    iCloud backup and automatic iPhone/iPad sync
                                </Link>{' '}
                                plus{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/family-sharing`}>
                                    Family Sharing
                                </Link>{' '}
                                for chosen accounts and budgets stay end-to-end encrypted with Apple’s Advanced Data Protection.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>On-device AI without cloud inference:</strong>{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/features/voice-transaction-entry`}
                                >
                                    Offline voice entry
                                </Link>
                                , receipt scanning, and category/tag suggestions run locally—read our{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/blog/on-device-ai-budget-app-explainer`}
                                >
                                    on-device AI technical explainer
                                </Link>{' '}
                                for storage and battery details.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Direct bank connections and local file imports:</strong> Sync Monobank, EU banks via your own Enable
                                Banking app, or Binance read-only directly from your device, or import CSV, Erste Bank George PDF, and
                                PrivatBank Privat24 Excel statements offline.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Full portability and inspectable code:</strong> Create a{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/database-backup`}>
                                    full database backup
                                </Link>{' '}
                                or{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/data-export`}>
                                    export to CSV
                                </Link>{' '}
                                anytime, and verify every privacy claim in our{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/blog/open-source-budgeting-transparency`}
                                >
                                    source-available codebase
                                </Link>
                                .
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Frequently Asked Questions</Trans>
                    </BlogArticleHeading>

                    <BlogFaqSection locale={lang}>
                        <BlogFaqItem question={<Trans>What separates local-first from standard offline mode?</Trans>}>
                            <Trans>
                                Standard offline mode caches server responses temporarily while keeping a remote server as authority.
                                Local-first software treats your device’s local database as the primary source of truth, allowing full
                                read/write functionality without connectivity and treating sync as peer replication.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Can local-first apps still share budgets across family devices?</Trans>}>
                            <Trans>
                                Yes. When changes are tracked as deterministic records or CRDT-style deltas, devices can share chosen
                                accounts and budgets via encrypted cloud channels—such as Apple iCloud Family Sharing in Budgie—without
                                storing plaintext data on a vendor server.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>How do backups work if there is no vendor cloud?</Trans>}>
                            <Trans>
                                You stay in charge of backup destinations. On iOS, Budgie supports automatic end-to-end encrypted iCloud
                                backup, while both iOS and Android let you export full encrypted database backups or portable CSV files to
                                storage you choose.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Does local-first architecture require higher subscription prices?</Trans>}>
                            <Trans>
                                Actually the opposite: offloading database reads, queries, and AI inference onto user devices slashes
                                ongoing server costs. That architectural efficiency allows Budgie to stay completely free with no
                                subscription or paywall.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>How can Budgie fetch bank transactions or currency rates while local-first?</Trans>}>
                            <Trans>
                                Local-first defines who owns storage, not an inability to make targeted network calls. Your phone fetches
                                exchange rates without uploading balances and connects directly to supported banks or imports downloaded
                                statements straight into your local ledger.
                            </Trans>
                        </BlogFaqItem>
                    </BlogFaqSection>
                </BlogArticleSection>
            </BlogArticleContent>
        </BlogArticlePageShell>
    );
}
