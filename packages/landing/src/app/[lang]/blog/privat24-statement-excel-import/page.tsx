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

export default async function Privat24StatementExcelImportPage(props: PageLangParam) {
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
                        <Trans>Privat24 Excel Export &amp; Import</Trans>
                    </BlogBreadcrumbCurrent>
                </BlogBreadcrumbs>

                <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight mb-6">
                    <Trans>Privat24 Statement in Excel: Export &amp; Budgie Import Guide</Trans>
                </h1>

                <p className="text-lg md:text-xl text-muted-foreground mb-6">
                    <Trans>
                        Move Universal and Payout card history across UAH, USD, and EUR from Privat24 spreadsheets straight into Budgie—with
                        bank categories, foreign conversion rates, and commissions kept intact on your device.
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
                                <Trans>privat24</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>excel</Trans>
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
                            PrivatBank has no personal open API for everyday budgeting apps, so importing your card history starts with an
                            Excel export (<code>.xls</code> or <code>.xlsx</code>) from Privat24. Unlike PDFs or CSVs, PrivatBank&apos;s
                            spreadsheet retains card metadata, exact timestamps, Privat24 categories, foreign-currency amounts, and bank
                            commissions—everything Budgie needs to build an accurate offline ledger on your phone.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Each card—whether a UAH Universal card, a Payout salary card, or a currency card in USD or EUR—imports into its
                            own account, and refreshing later takes a single long-press without creating duplicate entries. Full details
                            live on the{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/privatbank-import`}>
                                PrivatBank import
                            </Link>{' '}
                            feature page.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>At a Glance: PrivatBank Imports in Budgie</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Excel-only format:</strong> Budgie reads Privat24 <code>.xls</code> and <code>.xlsx</code>{' '}
                                spreadsheets directly; PrivatBank PDF and CSV exports are not accepted.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Multi-card &amp; multi-currency ready:</strong> Import UAH, USD, and EUR Universal or Payout cards
                                one by one, each named with the last four digits.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Privat24 category mapping:</strong> Built-in PrivatBank categories map automatically to Budgie
                                categories, leaving only unrecognized rows for bulk review.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>FX rates &amp; fee separation:</strong> Foreign-currency swipes keep both original and card amounts,
                                while same-currency bank commissions split into separate fee entries.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Zero server exposure:</strong> Spreadsheets stay strictly inside your phone&apos;s{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/offline-first`}>
                                    offline-first storage
                                </Link>{' '}
                                without ever leaving your device or requiring Privat24 credentials.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Why Excel Spreadsheets Beat Privat24 PDFs</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Privat24 lets you generate PDFs, CSVs, and Excel files, yet only the Excel export preserves every structured
                            column Budgie relies on. A PrivatBank PDF drops machine-readable card identifiers and mixes fee math into visual
                            tables, whereas the Excel spreadsheet separates date and time, Privat24 category, masked card number, operation
                            description, card-currency amount, original purchase currency and amount, and post-operation balance.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            That richer column structure is why Budgie enforces Excel selection for PrivatBank. If you ever need to bring in
                            statements from a completely different bank that only outputs plain text tables, use{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/csv-import`}>
                                CSV import
                            </Link>{' '}
                            to map columns yourself.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Downloading Card History in Privat24</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            PrivatBank exports cover one card per file. If your wallet includes a UAH Universal card (<em>Універсальна</em>
                            ), a Payout card (<em>Картка для виплат</em>), and a euro or dollar card, repeat the export for each card you
                            want tracked.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList ordered>
                        <BlogArticleListItem>
                            <Trans>Sign in to the Privat24 mobile app or web portal and select the target card.</Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                Navigate to <strong>My accounts → Card statements</strong> (the standard path in Privat24 help).
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                Select the broadest available date range starting from the card&apos;s opening operations so Budgie
                                reconstructs an accurate balance. Long spans can be split across sequential spreadsheets—overlapping dates
                                deduplicate cleanly.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                Pick <strong>Excel</strong> as the output format. When Privat24 emails large exports instead of downloading
                                immediately, save the spreadsheet attachment onto your phone&apos;s storage.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Loading the Spreadsheet on Your Phone</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList ordered>
                        <BlogArticleListItem>
                            <Trans>Launch Budgie, tap + on the bottom bar, and pick Account.</Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>Choose Privatbank inside Account Sync and tap Select File.</Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>Select the saved Excel file from Files or Downloads.</Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                Review the detected card ending shown on screen, toggle it on (or tap Select all), and tap Start Sync.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <figure className="mx-auto my-4 w-full max-w-[18rem]">
                        <AppShot
                            alt={t(i18n)`Budgie Privatbank import screen showing the detected card ending toggled on and ready to sync`}
                            locale={lang}
                            scene="privatbank-import-2"
                            sizes="18rem"
                            slug="privatbank-import"
                        />
                        <figcaption className="mt-3 text-center text-sm text-muted-foreground">
                            <Trans>Budgie previews the masked card found inside your Privat24 spreadsheet before importing.</Trans>
                        </figcaption>
                    </figure>

                    <BlogArticleProse>
                        <Trans>
                            Budgie creates a dedicated card account labeled with PrivatBank and its final four digits, backed up only to
                            your personal iCloud if you use iOS. Whenever you want fresh operations weeks later, export a newer Excel file
                            and long-press that PrivatBank card on Home—the file picker opens immediately for that card and merges only new
                            operations.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Categories, Foreign Card Swipes, and Bank Commissions</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>Once read on your device, Privat24 spreadsheets populate far more than raw dates and titles:</Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Mapped Privat24 categories:</strong> Familiar PrivatBank labels translate straight into Budgie
                                categories on arrival. Any unmapped label queues up by merchant for one-tap sorting via{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/features/bulk-categorize-transactions`}
                                >
                                    bulk categorization
                                </Link>
                                , alongside any custom rules you have saved.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Foreign-currency purchases:</strong> Paying in EUR, PLN, or USD with a UAH card preserves both the
                                charged hryvnia sum and the original purchase currency and amount, capturing the exact conversion rate the
                                bank applied.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Split bank fees:</strong> Whenever a same-currency charge deducts more from your card than the
                                purchase amount itself, Budgie isolates that extra commission inside{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/bank-fee-tracking`}>
                                    bank fee tracking
                                </Link>{' '}
                                so you see true merchant cost versus banking fees.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Own-card transfers:</strong> Moving money between your own Universal and Payout cards is detected by
                                description and paired cleanly without inflating monthly spending.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Pairing PrivatBank with Monobank and EU Accounts</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Most people keep PrivatBank alongside other active accounts rather than in isolation. Inside Budgie, your
                            Privat24 cards sit right beside automated{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/monobank-sync`}>
                                Monobank sync
                            </Link>{' '}
                            and European accounts inside a single{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/multi-currency`}>
                                multi-currency net worth view
                            </Link>
                            .
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Living abroad while still using Ukrainian cards? Read our complete playbook on{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/uah-eur-budget-ukrainians-in-eu`}
                            >
                                managing UAH and EUR budgets in the EU
                            </Link>
                            , or see how Austrian residents combine Privat24 with{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/erste-george-pdf-statement-import`}
                            >
                                Erste George PDF statement imports
                            </Link>
                            .
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Solving Privat24 Export &amp; Balance Mismatches</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Spreadsheet greyed out in file picker:</strong> Check that Privat24 exported an <code>.xls</code> or{' '}
                                <code>.xlsx</code> spreadsheet—PDFs and CSV downloads will not open here.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Ending balance disagrees with Privat24:</strong> Your first export started partway through the
                                card&apos;s lifetime. Export the earlier months and import them via long-press; duplicates are ignored.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Reissued card shows as a second account:</strong> A replaced card with new last four digits appears
                                as its own card identifier until you run Add Account once for the new card.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Long-press finds no matching card:</strong> That file belongs to a different PrivatBank card you
                                have not added yet—import it once through Add Account → Privatbank.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Questions About Privat24 Imports</Trans>
                    </BlogArticleHeading>

                    <BlogFaqSection locale={lang}>
                        <BlogFaqItem question={<Trans>Why does Budgie require Excel instead of PDF or CSV for PrivatBank?</Trans>}>
                            <Trans>
                                Privat24&apos;s Excel format preserves masked card endings, exact operation timestamps, bank categories, and
                                dual-currency purchase columns that PDFs strip out. Only Excel exports import under Privatbank.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Do Universal and Payout cards in UAH, USD, or EUR all work?</Trans>}>
                            <Trans>
                                Yes. Export each Universal, Payout, or foreign-currency card separately from Privat24 and Budgie creates an
                                account matching that card&apos;s currency and last four digits.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>How does Budgie handle foreign-currency purchases on a UAH card?</Trans>}>
                            <Trans>
                                Both the charged hryvnia total and the original purchase currency and amount from the spreadsheet are saved,
                                preserving the exact card exchange rate without manual recalculation.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>What happens if I re-import overlapping date ranges?</Trans>}>
                            <Trans>
                                Every operation is checked locally against existing records. Previously imported rows are skipped
                                automatically, so overlapping weekly or monthly exports never duplicate transactions.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Are Privat24 files processed on an external server?</Trans>}>
                            <Trans>
                                No. Parsing runs completely offline inside Budgie on your phone. Your spreadsheets and Privat24 history
                                never touch a Budgie server.
                            </Trans>
                        </BlogFaqItem>
                    </BlogFaqSection>
                </BlogArticleSection>
            </BlogArticleContent>
        </BlogArticlePageShell>
    );
}
