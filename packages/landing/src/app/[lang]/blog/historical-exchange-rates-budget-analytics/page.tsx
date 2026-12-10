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

export default async function HistoricalExchangeRatesBudgetAnalyticsArticle(props: PageLangParam) {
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
                        <Trans>Historical Exchange Rates in Budget Analytics</Trans>
                    </BlogBreadcrumbCurrent>
                </BlogBreadcrumbs>

                <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight mb-6">
                    <Trans>Historical Exchange Rates in Budget Analytics</Trans>
                </h1>

                <p className="text-lg md:text-xl text-muted-foreground mb-6">
                    <Trans>
                        A multi-currency spending report only tells the truth when every past expense keeps the exchange rate from the day
                        you paid it. Budgie locks each transaction&apos;s base-currency value to its transaction date for spending charts,
                        while using current rates strictly for live balances and net worth.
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
                                <Trans>exchange rates</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>analytics</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>CSV import</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>bank sync</Trans>
                            </Badge>
                        </>
                    }
                />
            </BlogArticleHero>

            <BlogArticleContent>
                <BlogArticleSection>
                    <BlogArticleProse>
                        <Trans>
                            Multi-currency budgets break silently when an app converts last year&apos;s spending using today&apos;s spot
                            rate. Every time an exchange rate moves, historical months rewrite themselves: old grocery bills appear smaller
                            or larger on your chart even though the money left your wallet months or years ago.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            That distortion hits hardest when you live or earn across borders—tracking accounts in both UAH and EUR,
                            migrating years of history via{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/csv-import`}>
                                CSV import
                            </Link>
                            , or comparing this year&apos;s budget against last year&apos;s. Budgie prevents silent rewriting by separating
                            original account amounts from transaction-date reporting values.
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
                                <strong>Two distinct jobs:</strong> Spending analytics measure what an expense cost on the day you paid it;
                                net worth measures what your accounts hold today.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Original numbers stay untouched:</strong> Every row keeps its exact native amount and account
                                currency alongside a derived base-currency value and historical rate.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Imports stay comparable:</strong> Multi-year exports lacking exchange-rate snapshots are valued
                                using built-in historical daily rates without altering original figures.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Clean currency switches:</strong> Changing your primary reporting currency recalculates derived base
                                values safely from historical rates instead of collapsing everything at today&apos;s rate.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Worked example: why today&apos;s rate distorts past budgets</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Suppose your main reporting currency in Budgie is EUR, and you also keep a hryvnia card for groceries and
                            subscriptions back home. Imagine an illustrative month two years ago when 40 UAH bought 1 EUR, and you spent
                            4,000 UAH on groceries—equal to €100 of real purchasing power on the day you stood at the checkout.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Now suppose the exchange rate later shifts to 45 UAH per EUR. Look at how two different budgeting approaches
                            report that exact same grocery run today:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Revaluing history at today&apos;s rate:</strong> Dividing 4,000 UAH by 45 turns that older €100
                                grocery trip into €88.89. Every prior month in UAH shrinks artificially on your trend line, making it look
                                like your spending rose by more than 12% in EUR even if your actual habits stayed flat.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Locking the transaction-date rate:</strong> Keeping the historical rate of 40 UAH per EUR records
                                €100 for that earlier month permanently. Your year-over-year chart compares what money truly cost you in
                                each period, while any UAH balance still sitting on your card today reflects today&apos;s 45 rate inside
                                your live portfolio.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <BlogArticleProse>
                        <Trans>
                            The same distortion works in reverse whenever your card currency strengthens against your reporting currency,
                            quietly inflating past months and throwing off your{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/budget-planning`}>
                                budget planning
                            </Link>{' '}
                            comparisons.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>The rule: store original truth and reporting value separately</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Every transaction in Budgie keeps three distinct pieces of currency information so neither auditability nor
                            speed suffers:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Native amount</strong> — The exact figure in the account&apos;s own currency. This matches your bank
                                receipt or statement line to the cent and never shifts when exchange rates move.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Base amount</strong> — The converted value in your chosen reporting currency, calculated using the
                                exchange rate for that transaction&apos;s date.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Base exchange rate</strong> — The historical rate used for that entry, saved right alongside it so
                                charts load instantly offline without recalculating years of history on every tap.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <BlogArticleProse>
                        <Trans>
                            Separating these values lets you inspect raw bank totals anytime while{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/spending-analytics`}>
                                spending analytics
                            </Link>{' '}
                            can total categories, tags, and custom date ranges cleanly across every currency you use.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>How imported history gets valued cleanly</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Bank spreadsheets and exports from older budgeting apps almost never carry historical exchange-rate snapshots.
                            Budgie treats missing base valuations as incomplete reporting data rather than broken transactions—your rows
                            remain usable immediately while historical rates fill in cleanly:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Automatic historical valuation</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                Budgie includes built-in historical daily exchange rates locally so multi-year lookups run cleanly on your
                                device.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                When entries lack a base-currency amount, the valuation update groups them by date, account currency, and
                                your reporting currency so multi-year imports finish quickly.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                Progress stays visible in Settings until valuation completes, ensuring charts never display half-rebuilt
                                numbers.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <BlogArticleProse>
                        <Trans>
                            New transactions apply the same principle as soon as they arrive—whether you type an expense by hand, import a
                            statement, or pull purchases automatically through{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/monobank-sync`}>
                                Monobank sync
                            </Link>
                            .
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Spending analytics vs multi-currency net worth</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Historical spending and live wealth answer two different questions. Your{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/net-worth-tracker`}>
                                net worth tracker
                            </Link>{' '}
                            asks, &ldquo;What are all my checking accounts, cash wallets, savings, and debts worth today?&rdquo; That number
                            must reflect today&apos;s exchange rates across every{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/multi-currency`}>
                                multi-currency account
                            </Link>
                            .
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Spending reports ask, &ldquo;What did life cost me in March or October?&rdquo; That answer belongs to
                            transaction-date rates. Combining both rules is essential for cross-border life—explore our practical guide on{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/uah-eur-budget-ukrainians-in-eu`}
                            >
                                running UAH and EUR accounts in one budget
                            </Link>{' '}
                            to see how bank sync, EU statement imports, and multi-currency balances fit together day to day.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Frequently Asked Questions</Trans>
                    </BlogArticleHeading>

                    <BlogFaqSection locale={lang}>
                        <BlogFaqItem question={<Trans>Does Budgie alter my original bank or CSV amounts?</Trans>}>
                            <Trans>
                                Never. Every transaction keeps its original account currency and exact native amount unchanged.
                                Base-currency totals are stored separately purely for cross-currency reporting.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>What happens if a historical exchange rate is unavailable for an older date?</Trans>}>
                            <Trans>
                                Budgie leaves the base value empty instead of fabricating a rate. That protects your totals from silent
                                guesswork and lets you spot or fill unvalued rows cleanly when rate data is available.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Why save the base amount instead of converting on the fly?</Trans>}>
                            <Trans>
                                Storing the converted base figure and transaction-date rate makes filtering, category breakdowns, and
                                multi-year trend charts instant on your phone—even offline—while keeping the exact rate auditable.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Can I switch my primary reporting currency later?</Trans>}>
                            <Trans>
                                Yes. Because original amounts stay intact and base values are derived, changing your main currency clears
                                and rebuilds reporting totals against historical daily rates for your new currency.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Do cross-currency transfers between my own cards use historical rates too?</Trans>}>
                            <Trans>
                                Yes. When you transfer money between accounts in different currencies, Budgie records both exact amounts and
                                the conversion rate between them, keeping balances accurate without counting transfers as spending.
                            </Trans>
                        </BlogFaqItem>
                    </BlogFaqSection>
                </BlogArticleSection>
            </BlogArticleContent>
        </BlogArticlePageShell>
    );
}
