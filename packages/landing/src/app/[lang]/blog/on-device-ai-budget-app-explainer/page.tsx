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

export default async function OnDeviceAiBudgetAppExplainerPage(props: PageLangParam) {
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
                        <Trans>On-Device AI in Your Budget App: How It Works</Trans>
                    </BlogBreadcrumbCurrent>
                </BlogBreadcrumbs>

                <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight mb-6">
                    <Trans>On-Device AI in Your Budget App: How It Works and Why It Matters</Trans>
                </h1>

                <p className="text-lg md:text-xl text-muted-foreground mb-6">
                    <Trans>
                        Budgie&apos;s AI runs directly on your phone instead of a remote cloud server. After an optional one-time download,
                        category suggestions, tag pills, transaction suggestions, non-Latin script translation, offline voice entry, and
                        receipt scanning all work locally with zero transactions ever sent to an AI cloud.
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
                                <Trans>on-device AI</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>privacy</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>offline</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>voice input</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>AI categorization</Trans>
                            </Badge>
                        </>
                    }
                />
            </BlogArticleHero>

            <BlogArticleContent>
                <BlogArticleSection>
                    <BlogArticleProse>
                        <Trans>
                            Most finance apps that advertise smart sorting send your merchant names, amounts, and notes across the internet
                            to a cloud provider. You get convenience, while a remote service receives an intimate map of where you shop,
                            eat, travel, and seek care.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Budgie keeps all intelligence inside the handset. Across the full{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/ai-features`}>
                                on-device AI suite
                            </Link>
                            , every suggestion, spoken note, translated label, and scanned receipt stays on your phone, works without an
                            internet connection, and leaves you with the final tap before anything saves.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Key takeaways</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Zero cloud exposure:</strong> No transaction descriptions, voice clips, or receipt photos are sent
                                to an external AI server.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Six local capabilities:</strong> Category suggestions, tag suggestions, transaction prefill pills,
                                non-Latin script translation, offline voice entry, and receipt scanning all happen on your device.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Opt-in download:</strong> On-device AI starts off on fresh installs. Turning it on downloads about
                                1.6 GB for categorization and suggestions, plus about 0.9 GB if you enable voice entry (~2.5 GB total).
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>On-demand battery use:</strong> Processing starts only when you open an entry sheet or tap the mic
                                and releases shortly after, never running silently in the background.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Human confirmation always wins:</strong> Suggestions appear as tappable pills or editable review
                                rows rather than overwriting your ledger automatically.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Cloud AI vs On-Device AI for Personal Finance</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            A spending ledger is far more personal than a web search. Over months of use, card charges reveal your medical
                            appointments, daily commute, household routines, donations, and travel plans. Moving that stream onto remote AI
                            servers creates unnecessary risks:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Server logs and retention</strong> — Cloud providers often log prompts for abuse checks or model
                                tuning, keeping sensitive merchant histories outside your control even when policies change later.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Breach targets</strong> — Centralizing millions of spending streams creates an attractive target.
                                Keeping inference on the handset removes that AI server target completely.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Connection dependence</strong> — Cloud features stall on flights, underground trains, or low-signal
                                trips. Local processing keeps working offline at the same speed.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <BlogArticleProse>
                        <Trans>
                            Phones have less memory than data centers, so an on-device app should not try to write essays or offer generic
                            investing commentary. Sorting transactions, matching familiar merchants, reading paper receipts, and
                            transcribing short spending phrases are compact tasks where local execution excels. You can read more about how
                            Budgie isolates user data on the{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/privacy`}>
                                privacy architecture page
                            </Link>
                            .
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Every On-Device AI Feature Inside Budgie</Trans>
                    </BlogArticleHeading>

                    <BlogArticleSubheading>
                        <Trans>Category, tag, and transaction suggestions</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Open a new expense and{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/ai-auto-categorization`}>
                                AI auto-categorization
                            </Link>{' '}
                            proposes likely categories as tappable pills before you finish typing. When two banks spell the same store
                            differently, Budgie compares meaning against transactions you already sorted rather than relying only on exact
                            text matches.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Once a category is chosen,{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/ai-tag-suggestions`}>
                                AI tag suggestions
                            </Link>{' '}
                            surface up to three tags you normally pair with similar purchases, while{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/features/ai-transaction-suggestions`}
                            >
                                transaction suggestions
                            </Link>{' '}
                            can also reuse a familiar comment and typical amount for repeating merchants. Your edits act as immediate
                            feedback: there is no cloud retraining queue to wait for.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Category translation for non-Latin scripts</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            If you track expenses across languages using Cyrillic, Greek, or Arabic names,{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/ai-category-translation`}>
                                AI category translation
                            </Link>{' '}
                            generates an editable English form and search keywords right below your original label. Your chosen category
                            title stays untouched, while search and matching work smoothly regardless of which script you type.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Offline voice transaction entry</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            With{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/voice-transaction-entry`}>
                                voice transaction entry
                            </Link>
                            , tapping the microphone in the quick-entry sheet lets you speak naturally — even multiple items at once, such
                            as coffee, a taxi ride, and parking in different currencies. Speech turns into text on your phone, splits into
                            individual review rows with suggested categories and matching currency accounts, and discards the audio without
                            uploading anything.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>On-device receipt scanning</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Paper bills and digital invoices work the same way. Through{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/receipt-scanning`}>
                                on-device receipt scanning
                            </Link>
                            , you can snap a photo with the camera, pick an image from Photos or Files, or share a receipt directly into
                            Budgie. Text recognition runs locally on your phone, extracts the total, date, and store, and checks whether a
                            matching bank purchase arrived within a day before to five days after the receipt so nothing gets
                            double-counted.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Read-only Siri budget questions on iPhone</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Need a quick check with your hands full?{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/siri-budget-questions`}>
                                Siri budget questions
                            </Link>{' '}
                            let you ask about category totals, account balances, net worth, or charges due in the next seven days. Answers
                            are prepared locally on your iPhone, stay strictly read-only, and hide all numbers whenever your PIN lock is
                            active.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Storage, Battery, and Full User Control</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Local intelligence trades a small slice of device storage for complete independence from remote servers. New
                            Budgie installs keep On-device AI switched off until you decide to enable it in Settings.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Optional one-time download:</strong> Enabling categorization and suggestions downloads roughly 1.6
                                GB once; adding offline voice entry brings the full bundle to around 2.5 GB. Recommended over Wi-Fi, with no
                                recurring downloads during daily budgeting.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Active only while you log:</strong> Budgie prepares local AI when you open a transaction form or tap
                                the microphone, stays warm for roughly half a minute after you finish, and releases memory once the app
                                leaves the foreground.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Easy fallback anytime:</strong> Flip the Settings switch off and no AI downloads or suggestions run.
                                Sorting smoothly falls back to your deterministic rules and the merchant category codes sent by your bank.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Honest Limits of Local AI</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Budgie builds narrow tools instead of pretending to be an all-knowing financial advisor. Understanding the
                            boundaries makes the workflow faster and safer:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>No invented categories or accounts:</strong> Suggestions come exclusively from the categories, tags,
                                and spending history inside your own ledger, never from crowdsourced profiles.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Warm-up pause on older phones:</strong> The first suggestion after a long break takes a brief moment
                                to prepare, while instant history-based pills step in right away so typing never blocks.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Better after your first few weeks:</strong> A brand-new ledger has little personal pattern to match
                                against yet. Importing history or confirming a couple weeks of expenses makes pills noticeably sharper.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>No silent edits:</strong> Budgie never writes, deletes, or recategorizes a transaction behind your
                                back. Every voice row, scanned receipt, or category pill waits for your confirmation.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Source-Available Privacy You Can Inspect</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Privacy claims mean far more when anyone can inspect the app itself. Budgie is source-available, so technically
                            curious readers can confirm directly that local suggestion calls stay offline, voice audio is processed in
                            memory and discarded once transcribed, learned history remains encrypted alongside your ledger when a PIN is
                            set, and zero usage analytics track which categories or AI buttons you tap.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Frequently Asked Questions</Trans>
                    </BlogArticleHeading>

                    <BlogFaqSection locale={lang}>
                        <BlogFaqItem question={<Trans>Does Budgie send any transactions or receipts to a cloud AI?</Trans>}>
                            <Trans>
                                No. Categorization pills, tag suggestions, script translations, voice transcription, and receipt text
                                recognition all run locally on your phone. Nothing leaves the device for AI processing.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>How much storage does on-device AI require?</Trans>}>
                            <Trans>
                                Categorization and suggestion models take roughly 1.6 GB, and adding offline voice entry brings the combined
                                download to about 2.5 GB. Everything is opt-in in Settings and downloads only once.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Can I scan receipts and dictate expenses without internet access?</Trans>}>
                            <Trans>
                                Yes. Once the optional voice and AI files are downloaded, voice entry, receipt scanning, category
                                suggestions, and tag suggestions all work identically in airplane mode or off the grid.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Will local AI drain my battery in the background?</Trans>}>
                            <Trans>
                                No. Budgie never runs AI jobs in the background. It wakes only while you create or edit a transaction or use
                                voice entry, then releases memory shortly after you close the sheet.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>What happens if I leave On-device AI turned off?</Trans>}>
                            <Trans>
                                Budgie still works cleanly as a full expense tracker. Nothing downloads, and automatic sorting relies on
                                your own categorization rules plus merchant category codes from synced or imported bank transactions.
                            </Trans>
                        </BlogFaqItem>
                    </BlogFaqSection>
                </BlogArticleSection>
            </BlogArticleContent>
        </BlogArticlePageShell>
    );
}
