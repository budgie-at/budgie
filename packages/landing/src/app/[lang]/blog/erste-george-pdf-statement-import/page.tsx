/* eslint-disable max-lines, max-lines-per-function */
import { t } from '@lingui/core/macro';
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
import { BlogBreadcrumbCurrent } from '../../../../blog/component/blog-breadcrumb-current/blog-breadcrumb-current';
import { BlogBreadcrumbLink } from '../../../../blog/component/blog-breadcrumb-link/blog-breadcrumb-link';
import { BlogBreadcrumbs } from '../../../../blog/component/blog-breadcrumbs/blog-breadcrumbs';
import { BlogFaqItem } from '../../../../blog/component/blog-faq-item/blog-faq-item';
import { BlogFaqSection } from '../../../../blog/component/blog-faq-section/blog-faq-section';
import { createBlogGenerateMetadata } from '../../../../blog/utils/create-blog-generate-metadata.util';
import { AppShot } from '../../../../generic/component/app-shot/app-shot';
import { PageLangParam, initLingui } from '../../../../i18n/init-lingui';
import { Badge } from '../../../../ui/badge';

import { ARTICLE_METADATA } from './metadata';

export const generateMetadata = createBlogGenerateMetadata(ARTICLE_METADATA);

export default async function ErsteGeorgePdfStatementImportPage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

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
                        <Trans>Erste George PDF Statement Import</Trans>
                    </BlogBreadcrumbCurrent>
                </BlogBreadcrumbs>

                <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight mb-6">
                    <Trans>Import Erste Bank George PDF Statements into Budgie</Trans>
                </h1>

                <p className="text-lg md:text-xl text-muted-foreground mb-6">
                    <Trans>
                        Turn Austrian George Kontoauszüge into a structured euro household ledger on your phone—keeping IBAN matching,
                        German booking lines, and ATM cash transfers intact without entering bank credentials.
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
                                <Trans>erste</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>george</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>pdf</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>import</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>how-to</Trans>
                            </Badge>
                        </>
                    }
                />
            </BlogArticleHero>

            <BlogArticleContent>
                <BlogArticleSection>
                    <BlogArticleProse>
                        <Trans>
                            To import an Erste Bank statement into Budgie, download your EUR account&apos;s regular A4 PDF{' '}
                            <em>Kontoauszug</em> inside George, open Budgie&apos;s Account Sync menu, select Erste Bank, and pick the saved
                            PDF. Budgie reads every booking on your phone—never uploading your statement to a server—matches your Austrian
                            IBAN automatically, recognizes ATM cash withdrawals, and skips duplicate lines whenever you bring in newer
                            months.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Whether you keep an Austrian <em>Haushaltsbuch</em> solely in euros or pair Erste Bank with European Open
                            Banking and Ukrainian cards, file-based import gives you full historical accuracy without handing over your
                            George login. Explore the full capability overview on our{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/erste-bank-pdf-import`}>
                                Erste Bank PDF import
                            </Link>{' '}
                            page.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Key Takeaways for Austrian Erste Users</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Built for Erste Bank Austria EUR accounts:</strong> Reads standard George A4 PDF statements without
                                manual column setup or third-party converters.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Private on-device reading:</strong> Your PDF never leaves your phone; Budgie needs no George
                                password, card PIN, or Budgie cloud account.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Automatic IBAN linking &amp; deduplication:</strong> Recurring imports route straight into the
                                matching Erste EUR account and ignore rows already saved.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Austrian cash &amp; merchant awareness:</strong> Card location details become notes, and ATM
                                withdrawals link directly into a single EUR cash wallet.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Composable with EU &amp; multi-currency banking:</strong> Run Erste PDFs alongside live European
                                bank connections via Enable Banking or other international accounts.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Downloading Your Kontoauszug from George</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Every Erste Bank statement covers a discrete calendar slice since the prior issue, and George retains up to
                            three years of archive PDFs. Starting from the earliest statement you care about ensures Budgie&apos;s running
                            euro balance aligns with George from day one.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList ordered>
                        <BlogArticleListItem>
                            <Trans>
                                Sign in to George on desktop or mobile and select your Austrian euro checking account (<em>Girokonto</em>).
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                Open the statements archive: click <strong>Kontoauszüge</strong> on the account screen in a browser, or tap{' '}
                                <strong>Funktionen</strong> followed by <strong>Kontoauszüge</strong> inside the George mobile app.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                Download each period as the standard A4 PDF layout. If you want multiple years of Austrian household
                                history, grab the older quarterly or monthly files too—overlapping date ranges cause zero harm.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                Store the PDFs in your phone&apos;s Files app (via AirDrop, email, or direct mobile download) so
                                Budgie&apos;s file selector can reach them offline.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Bringing the Statement into Your Ledger</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList ordered>
                        <BlogArticleListItem>
                            <Trans>Open Budgie, tap the + button in the bottom bar, and pick Account.</Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>Under Account Sync, select Erste Bank to open the guided PDF picker.</Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>Tap Select File and choose one of the George PDFs saved on your device.</Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                Confirm the discovered Austrian IBAN shown in the preview toggle (or tap Select all) and confirm with Start
                                Sync.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <figure className="mx-auto my-4 w-full max-w-[18rem]">
                        <AppShot
                            alt={t(i18n)`Budgie Erste Bank PDF import screen displaying the detected IBAN account and toggle switch`}
                            locale={lang}
                            scene="erste-bank-pdf-import-1"
                            sizes="18rem"
                            slug="erste-bank-pdf-import"
                        />
                        <figcaption className="mt-3 text-center text-sm text-muted-foreground">
                            <Trans>Budgie previews the IBAN found inside your George PDF before saving anything.</Trans>
                        </figcaption>
                    </figure>

                    <BlogArticleProse>
                        <Trans>
                            First-time setup creates an account named <strong>Erste EUR</strong> anchored to your IBAN and populates its
                            transactions locally, backed up only to your private iCloud on iOS under our{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/privacy`}>
                                strict privacy guarantees
                            </Link>
                            . For future months, simply save the latest George PDF and long-press the Erste card on Budgie&apos;s home
                            screen to jump straight to the file picker—Budgie reports how many bookings were added and skips everything
                            already imported.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>How German Booking Text, SEPA Debits, and ATM Cash Map</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Austrian bank statements pack rich merchant context inside plain German booking lines without pre-assigned
                            categories. Budgie extracts each signal cleanly so your monthly <em>Haushaltsbuch</em> requires minimal manual
                            cleanup:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Austrian grocers &amp; card locations:</strong> Everyday debit swipes at merchants like BILLA, SPAR,
                                or HOFER keep the merchant title alongside city and country codes preserved inside the transaction note.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>SEPA Lastschrift &amp; Dauerauftrag:</strong> Recurring rent, electricity, mobile plans, and
                                Vienna/regional transit debits arrive with their statement booking date and exact euro sign. Set up{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/features/categorization-rules`}
                                >
                                    categorization rules
                                </Link>{' '}
                                once and every future matching debit categorizes itself.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>ATM cash withdrawals:</strong> Cash machine withdrawals (<em>AUTOMAT</em>) are automatically
                                detected. Maintain one EUR cash wallet in Budgie and those withdrawals convert cleanly into transfers to
                                cash instead of inflating expenses; if you keep several EUR cash wallets, they collect in Categorize for
                                quick assignment.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>IBAN continuity:</strong> Storing your IBAN on the account guarantees sequential PDFs merge into the
                                same account rather than spawning duplicates.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Combining Erste PDFs with EU Open Banking and Other Currencies</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Many residents in Austria split daily spending across Erste Bank and digital European accounts or home-country
                            cards. Alongside Erste PDFs, Budgie supports direct{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/eu-bank-sync`}>
                                EU bank sync
                            </Link>{' '}
                            for banks like N26 and Trade Republic (plus Wise) through your own Enable Banking application—sending data
                            directly from your bank to your phone with zero Budgie server in between.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Have another Austrian or international bank that only exports spreadsheets? Map columns once with{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/csv-import`}>
                                CSV import
                            </Link>
                            , or review every supported connection inside our{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/bank-sync`}>
                                bank sync hub
                            </Link>
                            . Households balancing Austrian euros with Ukrainian hryvnia can follow our guide to{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/uah-eur-budget-ukrainians-in-eu`}
                            >
                                tracking UAH and EUR in one budget
                            </Link>
                            , or bring in Ukrainian bank cards via{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/privat24-statement-excel-import`}
                            >
                                Privat24 Excel statement imports
                            </Link>{' '}
                            under unified{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/multi-currency`}>
                                multi-currency reporting
                            </Link>
                            .
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Resolving Common Erste Import Snags</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>File rejected as unsupported:</strong> Confirm the PDF is a standard A4 euro <em>Kontoauszug</em>{' '}
                                from Erste Bank Austria in George rather than a credit-card summary, investment report, or another
                                bank&apos;s layout.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Running EUR total trails George:</strong> Budgie calculates balances from imported rows, so missing
                                an earlier month shifts the total. Import the older PDFs too; existing bookings stay untouched.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Long-press reports no matching account:</strong> That PDF carries an IBAN not yet added in Budgie.
                                Run the initial Add Account flow once for the new IBAN.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Bookings arrive uncategorized:</strong> George PDFs omit bank categories. Sort the initial batch
                                grouped by merchant in Categorize and tap Quick rule so future BILLA, SPAR, or landlord debits sort
                                automatically.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Frequently Asked Questions</Trans>
                    </BlogArticleHeading>

                    <BlogFaqSection locale={lang}>
                        <BlogFaqItem question={<Trans>Does Erste George import work for credit cards or foreign-currency accounts?</Trans>}>
                            <Trans>
                                Budgie&apos;s dedicated Erste importer is built for EUR checking accounts at Erste Bank in Austria using the
                                standard George A4 PDF layout. For other card statements or banks, use CSV import.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>How are German booking lines and timestamps recorded?</Trans>}>
                            <Trans>
                                Each transaction stores the exact statement booking date, euro amount, and original German booking text as
                                the title, with city and country captured in the note for card payments. George PDFs do not include a time
                                of day.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>What happens to ATM cash withdrawals in Budgie?</Trans>}>
                            <Trans>
                                Budgie detects Erste ATM withdrawals automatically. If you maintain exactly one EUR cash account, they
                                convert into transfers into your cash wallet; otherwise they wait in Categorize so you can assign them.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Can I re-import overlapping George PDFs without duplicating expenses?</Trans>}>
                            <Trans>
                                Yes. Budgie checks every line against your stored IBAN and bookings, skips anything already imported, and
                                displays a clear summary of new versus skipped rows.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Do I ever share my George username or cardTAN with Budgie?</Trans>}>
                            <Trans>
                                Never. You download the PDF directly inside George and open it locally in Budgie. Neither your credentials
                                nor your statement ever touch an external Budgie server.
                            </Trans>
                        </BlogFaqItem>
                    </BlogFaqSection>
                </BlogArticleSection>
            </BlogArticleContent>
        </BlogArticlePageShell>
    );
}
