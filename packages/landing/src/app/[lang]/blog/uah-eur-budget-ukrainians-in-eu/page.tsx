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
import { BlogArticleSubheading } from '../../../../blog/component/blog-article-subheading/blog-article-subheading';
import { BlogBreadcrumbCurrent } from '../../../../blog/component/blog-breadcrumb-current/blog-breadcrumb-current';
import { BlogBreadcrumbLink } from '../../../../blog/component/blog-breadcrumb-link/blog-breadcrumb-link';
import { BlogBreadcrumbs } from '../../../../blog/component/blog-breadcrumbs/blog-breadcrumbs';
import { BlogFaqItem } from '../../../../blog/component/blog-faq-item/blog-faq-item';
import { BlogFaqSection } from '../../../../blog/component/blog-faq-section/blog-faq-section';
import { createBlogGenerateMetadata } from '../../../../blog/utils/create-blog-generate-metadata.util';
import { FeaturePageMedia } from '../../../../feature/component/feature-page-media/feature-page-media';
import { AppShot } from '../../../../generic/component/app-shot/app-shot';
import { PageLangParam, initLingui } from '../../../../i18n/init-lingui';
import { Badge } from '../../../../ui/badge';

import { ARTICLE_METADATA } from './metadata';

export const generateMetadata = createBlogGenerateMetadata(ARTICLE_METADATA);

export default async function UahEurBudgetUkrainiansInEuArticle(props: PageLangParam) {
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
                        <Trans>UAH &amp; EUR Budgeting in the EU</Trans>
                    </BlogBreadcrumbCurrent>
                </BlogBreadcrumbs>

                <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight mb-6">
                    <Trans>UAH and EUR Accounts in One Budget App: 2026 Guide for Ukrainians in the EU</Trans>
                </h1>

                <p className="text-lg md:text-xl text-muted-foreground mb-6">
                    <Trans>
                        Combine live Monobank sync, Privat24 Excel imports, Austrian Erste George PDFs, and live EU banks like N26 and Trade
                        Republic into one private UAH and EUR budget—with historical FX rates, iCloud family sharing, sinking funds, and
                        runway.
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
                                <Trans>multi-currency</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>Monobank</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>Erste Bank</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>net worth</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>exchange rates</Trans>
                            </Badge>
                        </>
                    }
                />
            </BlogArticleHero>

            <BlogArticleContent>
                <BlogArticleSection>
                    <BlogArticleProse>
                        <Trans>
                            Living across two financial systems means earning rent and salaries in euros while supporting family,
                            subscriptions, and savings in hryvnia. Budgie solves cross-border budgeting by keeping every account in its
                            native currency inside one private mobile app: Monobank and European banks like N26 or Trade Republic sync
                            automatically, while Privat24 Excel spreadsheets and Erste Bank George PDFs import locally in seconds—all rolled
                            up into one net worth and monthly budget in EUR or UAH.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Instead of juggling four banking apps and stale spreadsheets, you get accurate historical exchange conversion,
                            optional iCloud sharing with your partner, sinking funds for big trips home, and a live runway calculation
                            across both currencies.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Key Takeaways for Cross-Border Households</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Ukrainian + EU banks side by side:</strong> Pair direct Monobank sync and Privat24 Excel imports
                                with Austrian Erste George PDFs and live Enable Banking connections for N26, Trade Republic, and Wise.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Historical FX rates built in:</strong> Past hryvnia expenses convert at the rate of the day they
                                occurred so currency swings never distort older analytics.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Selective iCloud family sharing:</strong> Share chosen euro household accounts or budgets with your
                                partner on iPhone and iPad while keeping private accounts separate.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Sinking funds &amp; financial runway:</strong> Set aside monthly reserves for annual permits or
                                trips home and monitor how many months your total savings last.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Connecting All Four Corners of Your Cross-Border Wallet</Trans>
                    </BlogArticleHeading>

                    <BlogArticleSubheading>
                        <Trans>Ukrainian Banks: Live Monobank Sync &amp; Privat24 Excel Imports</Trans>
                    </BlogArticleSubheading>
                    <BlogArticleProse>
                        <Trans>
                            For Monobank, paste your personal token once and select your UAH, EUR, and USD cards alongside savings jars via{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/monobank-sync`}>
                                Monobank sync
                            </Link>
                            . For PrivatBank, export your Universal or Payout card statements as Excel spreadsheets and follow our{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/privat24-statement-excel-import`}
                            >
                                Privat24 Excel statement import guide
                            </Link>{' '}
                            to preserve PrivatBank categories, foreign-card rates, and commissions.
                        </Trans>
                    </BlogArticleProse>

                    <FeaturePageMedia>
                        <AppShot
                            alt={t(i18n)`Monobank cards and jars selected for sync in Budgie`}
                            locale={lang}
                            scene="monobank-sync-1"
                            sizes="(min-width: 768px) 19rem, 17rem"
                            slug="monobank-sync"
                        />
                    </FeaturePageMedia>

                    <BlogArticleSubheading>
                        <Trans>European Banks: Direct Enable Banking Sync &amp; Erste George PDFs</Trans>
                    </BlogArticleSubheading>
                    <BlogArticleProse>
                        <Trans>
                            Across the EU, banks such as N26, Trade Republic, and Wise connect live through your own Enable Banking
                            application using{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/eu-bank-sync`}>
                                EU bank sync
                            </Link>
                            —talking straight from your phone to your bank with zero Budgie server in the loop. If you bank in Austria with
                            Erste Bank or Sparkasse, follow our{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/erste-george-pdf-statement-import`}
                            >
                                Erste George PDF statement import guide
                            </Link>{' '}
                            to pull EUR <em>Kontoauszüge</em> directly from your phone&apos;s files.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Physical Cash Wallets in Both Currencies</Trans>
                    </BlogArticleSubheading>
                    <BlogArticleProse>
                        <Trans>
                            Keep separate cash accounts for EUR and UAH. Recording cash groceries or market stalls in the currency actually
                            handed over prevents silent rounding mistakes and lets Austrian ATM withdrawals map straight into EUR cash.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Any Other European or Ukrainian Bank via CSV</Trans>
                    </BlogArticleSubheading>
                    <BlogArticleProse>
                        <Trans>
                            If another local bank is not yet listed under Enable Banking or dedicated importers, export its spreadsheet and
                            match columns once with{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/csv-import`}>
                                CSV import
                            </Link>
                            , or browse every supported connection on our{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/bank-sync`}>
                                bank sync hub
                            </Link>
                            .
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Unified Net Worth &amp; Historical Exchange Valuation</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Set your primary reporting currency—typically EUR once settled in Europe, or UAH if you still measure savings in
                            hryvnia—inside Settings. Each card continues showing its exact native balance, while the{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/net-worth-tracker`}>
                                net worth tracker
                            </Link>{' '}
                            sums every asset and liability into one live headline figure.
                        </Trans>
                    </BlogArticleProse>

                    <FeaturePageMedia>
                        <AppShot
                            alt={t(i18n)`Budgie home screen showing one total net worth across UAH and EUR accounts`}
                            locale={lang}
                            scene="net-worth-tracker-1"
                            sizes="(min-width: 768px) 19rem, 17rem"
                            slug="net-worth-tracker"
                        />
                    </FeaturePageMedia>

                    <BlogArticleProse>
                        <Trans>
                            Crucially, Budgie stores years of daily exchange rates offline. Whenever UAH/EUR moves sharply, last year&apos;s
                            expenses keep the rate from the day you paid rather than rewriting old spending charts at today&apos;s rate.
                            Learn how date-accurate valuation protects long-term comparisons in{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/historical-exchange-rates-budget-analytics`}
                            >
                                historical exchange rates in budget analytics
                            </Link>
                            .
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Cross-Currency Transfers Without Inflating Spending</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Sending euros from N26 or Erste Bank to your Monobank card—or converting between Wise EUR and UAH
                            accounts—should adjust balances without inflating monthly expenses. Record or convert those payments into a{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/multi-currency`}>
                                multi-currency transfer
                            </Link>{' '}
                            and enter the exact amount received on the other side. Budgie retains both currencies and the applied conversion
                            rate while excluding the transfer from budget consumption.
                        </Trans>
                    </BlogArticleProse>

                    <FeaturePageMedia>
                        <AppShot
                            alt={t(i18n)`Multi-currency accounts in EUR and UAH displayed together inside Budgie`}
                            locale={lang}
                            scene="multi-currency-1"
                            sizes="(min-width: 768px) 19rem, 17rem"
                            slug="multi-currency"
                        />
                    </FeaturePageMedia>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Shared Family Budgets, Sinking Funds &amp; Runway</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Managing life abroad often goes beyond tracking one person&apos;s cards. Budgie packs three planning tools built
                            for households navigating two countries:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Selective iCloud family sharing:</strong> On iPhone and iPad,{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/family-sharing`}>
                                    family sharing
                                </Link>{' '}
                                lets you share joint EUR rent accounts, grocery budgets, or UAH support funds with your partner via iCloud
                                while keeping personal cards completely private.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Sinking funds &amp; trip budgets:</strong> Use{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/sinking-funds`}>
                                    sinking funds
                                </Link>{' '}
                                to set aside money every month toward annual car insurance, residence permit fees, or holiday trips back to
                                Ukraine without blowing up one month&apos;s safe-to-spend limit.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Combined currency runway:</strong>{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/runway`}>
                                    Runway
                                </Link>{' '}
                                compares your combined EUR and UAH liquid balances against typical monthly spending so you know right on
                                Home how many months of cushion your household holds—or how much you add each month.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <FeaturePageMedia>
                        <AppShot
                            alt={t(i18n)`Budgie Runway view comparing monthly expenses against total liquid savings`}
                            locale={lang}
                            scene="runway-1"
                            sizes="(min-width: 768px) 19rem, 17rem"
                            slug="runway"
                        />
                    </FeaturePageMedia>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>A Practical Monthly Routine Across Two Currencies</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList ordered>
                        <BlogArticleListItem>
                            <Trans>
                                Let Monobank and Enable Banking EU accounts (such as N26 or Trade Republic) refresh automatically when you
                                open Budgie.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                Once a month, long-press your Privat24 and Erste Bank cards on Home to merge fresh Excel or George PDF
                                statements without duplicating prior entries.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                Clear the Categorize inbox in bulk, convert cross-border transfers between your EUR and UAH accounts, and
                                confirm your shared iCloud household budget stays on track.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                Review sinking fund reserves and Runway on Home so you always know how long your combined savings last.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Frequently Asked Questions</Trans>
                    </BlogArticleHeading>

                    <BlogFaqSection locale={lang}>
                        <BlogFaqItem question={<Trans>Can I mix live bank sync and file imports in the same budget?</Trans>}>
                            <Trans>
                                Yes. Many Ukrainians run live Monobank and N26 or Trade Republic syncs alongside periodic Privat24 Excel
                                spreadsheets and Erste George PDFs. Every account feeds into one unified monthly budget and net worth.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Will exchange rate fluctuations rewrite my past UAH spending?</Trans>}>
                            <Trans>
                                No. Original amounts stay frozen in each account&apos;s currency, and historical transactions convert using
                                the daily rate from the date they took place.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>How does family sharing handle personal vs joint accounts?</Trans>}>
                            <Trans>
                                You pick which individual accounts and budgets to share through iCloud on iPhone and iPad. Any Ukrainian or
                                European account you leave unshared never leaves your personal devices.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Should I set EUR or UAH as my main currency?</Trans>}>
                            <Trans>
                                Choose whichever currency governs your monthly rent, groceries, and salary—usually EUR while living in the
                                EU. You can switch main currency anytime in Settings and totals update instantly.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Can I track Wise balances alongside Monobank and Erste?</Trans>}>
                            <Trans>
                                Yes. Wise connects through your own Enable Banking app inside EU bank sync, placing each currency balance as
                                its own account beside Monobank, Privat24, and Erste.
                            </Trans>
                        </BlogFaqItem>
                    </BlogFaqSection>
                </BlogArticleSection>
            </BlogArticleContent>
        </BlogArticlePageShell>
    );
}
