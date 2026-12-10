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

export default async function MonobankExpenseTrackingArticle(props: PageLangParam) {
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
                        <Trans>Monobank expense tracking</Trans>
                    </BlogBreadcrumbCurrent>
                </BlogBreadcrumbs>

                <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight mb-6">
                    <Trans>Automated Monobank Expense Tracking &amp; Monthly Budgeting</Trans>
                </h1>

                <p className="text-lg md:text-xl text-muted-foreground mb-6">
                    <Trans>
                        Once your Monobank cards and jars sync into Budgie, merchant codes sort purchases automatically, custom rules lock
                        in your exceptions, jar transfers stop inflating expenses, and Pay in Parts plans stay tracked on Home.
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
                                <Trans>monobank</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>budgeting</Trans>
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
                            Tracking Monobank spending automatically means connecting your personal token once and letting Budgie turn every
                            card swipe, jar top-up, bank commission, and installment payment into a clean monthly budget. Purchases
                            categorize immediately via merchant codes, custom rules override broad defaults, internal transfers merge out of
                            spending totals, and analytics unify UAH alongside EUR or USD cards without spreadsheets.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Haven&apos;t linked your cards yet? Start with our{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/blog/monobank-api-token`}>
                                Monobank API token setup guide
                            </Link>{' '}
                            first—everything below takes over the moment your accounts appear.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>What Happens Automatically After Setup</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Instant MCC classification:</strong> Over 1,050 merchant category codes sort groceries, pharmacies,
                                cafes, and transport the second transactions sync.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>One-tap rules &amp; tags:</strong> Quick rules remember merchant overrides forever, while tags let
                                you slice vacations or work expenses across categories.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Jar savings &amp; cashback accuracy:</strong> Card-to-jar top-ups merge as neutral transfers, while
                                cashback rewards and bank fees keep accurate records.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Pay in Parts obligation tracking:</strong> Convert installment buys into tracked schedules so
                                upcoming monthly slices never surprise your cash flow.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Unified UAH &amp; EUR reporting:</strong> Combine Black, White, and foreign-currency cards into one
                                live budget and category breakdown.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Automatic MCC Categories &amp; Categorize Inbox</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Every Monobank card payment arrives carrying a four-digit merchant category code (MCC) alongside the merchant
                            name, original foreign currency amount, and any note you typed in Monobank. Budgie maps roughly 1,050 codes out
                            of the box—so a Silpo receipt lands in Groceries and an Uber ride lands in Transport automatically via{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/mcc-auto-category`}>
                                MCC auto-categorization
                            </Link>
                            .
                        </Trans>
                    </BlogArticleProse>

                    <figure className="mx-auto my-4 w-full max-w-[18rem]">
                        <AppShot
                            alt={t(
                                i18n
                            )`Budgie expense screen for a Silpo purchase from Monobank displaying its Grocery merchant code and assigned Groceries category`}
                            locale={lang}
                            scene="mcc-auto-category-1"
                            sizes="18rem"
                            slug="mcc-auto-category"
                        />
                        <figcaption className="mt-3 text-center text-sm text-muted-foreground">
                            <Trans>Merchant category codes assign everyday purchases before you open the app.</Trans>
                        </figcaption>
                    </figure>

                    <BlogArticleProse>
                        <Trans>
                            Prefer pure manual sorting? Toggle off <strong>Auto-assign categories from MCC</strong> under Settings → General
                            for future arrivals. Anything left uncategorized—such as peer transfers without an MCC—gathers in the Missing
                            categories pill and groups cleanly by merchant inside Categorize.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Overriding Broad Merchants with Custom Rules</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Merchant codes describe the store, not every purchase inside it: a supermarket swipe might be household cleaning
                            supplies or a birthday gift, and a P2P transfer might be monthly rent. Whenever you correct a category or attach
                            a tag on a synced transaction, Budgie pops up a <strong>Quick rule</strong> pill right above the amount.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Tap once and{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/categorization-rules`}>
                                categorization rules
                            </Link>{' '}
                            match future payments by merchant name, comment text, amount, card, or MCC—always taking priority over the
                            default merchant-code mapping.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Jar Savings, Cashback, Fees, and Transfer Merging</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Monobank users rely heavily on Jars (<em>Банки</em>) for savings goals and emergency reserves. Moving money from
                            your Black card into a travel jar produces two bank lines: an outflow on the card and an inflow on the jar. Left
                            separate, both your spending and income look artificially inflated.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Budgie&apos;s{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/transfer-pair-detection`}>
                                transfer pair detection
                            </Link>{' '}
                            links matching outflows and inflows between your Monobank cards and jars into a single neutral transfer, keeping
                            jar balances visible in net worth while leaving monthly spending charts clean. Any ambiguous pair stays unmerged
                            so nothing is guessed silently, and you can inspect or split a merged transfer at any time.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Meanwhile, Monobank commissions split into dedicated <strong>Bank Fees &amp; Charges</strong> lines so you see
                            what went to banking costs even on transfers, and card cashback rewards recorded on transactions remain visible
                            in your statement history. You can also explore how{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/bank-fee-tracking`}>
                                bank fee tracking
                            </Link>{' '}
                            separates card commissions across every connected institution.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Tracking Pay in Parts Installment Plans</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Buying electronics or furniture via Monobank <em>Покупка частинами</em> (Pay in Parts) splits one large purchase
                            into smaller monthly card charges that can blur together with everyday groceries. Instead of tracking remaining
                            installments in notes, convert the initial charge into an{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/installment-tracking`}>
                                installment plan
                            </Link>
                            .
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Choose the payment count—2 to 24 parts—and Budgie tracks what remains owed under You owe on Home, matching each
                            subsequent monthly deduction within a three-day window automatically. Full step-by-step instructions live in our{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/blog/pay-in-parts-purchases`}>
                                Pay in Parts tracking guide
                            </Link>
                            .
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Monthly Budgets, Spending Analytics &amp; UAH+EUR Reporting</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Once several months of Monobank history are on your device,{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/budget-planning`}>
                                budget planning
                            </Link>{' '}
                            calculates Suggested category limits straight from your real past averages, and optional alerts warn you at 80%
                            and 100% of any category cap.
                        </Trans>
                    </BlogArticleProse>

                    <figure className="mx-auto my-4 w-full max-w-[18rem]">
                        <AppShot
                            alt={t(
                                i18n
                            )`Budgie spending analytics view showing monthly spent, income, and category breakdown excluding internal transfers`}
                            locale={lang}
                            scene="spending-analytics-1"
                            sizes="18rem"
                            slug="spending-analytics"
                        />
                        <figcaption className="mt-3 text-center text-sm text-muted-foreground">
                            <Trans>Category and tag analytics keep your own card-to-jar moves out of real spending.</Trans>
                        </figcaption>
                    </figure>

                    <BlogArticleProse>
                        <Trans>
                            Open{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/spending-analytics`}>
                                spending analytics
                            </Link>{' '}
                            to compare categories or custom tags over any timeframe. If you hold a UAH Black card alongside a EUR or USD
                            Monobank card—or pair Monobank with European accounts—
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/multi-currency`}>
                                multi-currency reporting
                            </Link>{' '}
                            folds every purchase into your main currency using historical daily rates while preserving every original
                            hryvnia and euro sum.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Weekly 3-Minute Check-In Routine</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList ordered>
                        <BlogArticleListItem>
                            <Trans>Open Budgie once to pull the latest Monobank arrivals immediately in the foreground.</Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>Clear the Missing categories pill in Categorize—grouping repeated merchants together.</Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                Accept Quick rule suggestions on recurring transfers or specialty shops so they auto-sort next month.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>Check Home installment cards and category meters approaching 80% before weekend spending.</Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Frequently Asked Questions</Trans>
                    </BlogArticleHeading>

                    <BlogFaqSection locale={lang}>
                        <BlogFaqItem question={<Trans>How are Monobank jar top-ups and withdrawals counted?</Trans>}>
                            <Trans>
                                Matching movements between your Monobank cards and jars merge automatically into transfers between your own
                                accounts, keeping them out of monthly expense and income charts while preserving accurate jar balances.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>What happens when I spend in euros or dollars on a UAH Monobank card?</Trans>}>
                            <Trans>
                                Budgie records both the charged hryvnia amount and the original foreign purchase currency, so your account
                                balance matches Monobank while reports stay accurate in your chosen main currency.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Can I override a wrong MCC category permanently?</Trans>}>
                            <Trans>
                                Yes. Edit the transaction&apos;s category once and accept the Quick rule pill that appears above the amount.
                                Rules always outrank default MCC guesses on future syncs.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>How does Budgie treat Monobank Pay in Parts payments?</Trans>}>
                            <Trans>
                                Convert the first charge into a Pay in Parts installment plan (2 to 24 payments). Budgie displays remaining
                                debt on Home and links each monthly slice as Monobank syncs it.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Do I need to open Budgie for new transactions to sync?</Trans>}>
                            <Trans>
                                Opening the app fetches new Monobank entries right away, while your phone&apos;s operating system also runs
                                periodic background refreshes automatically.
                            </Trans>
                        </BlogFaqItem>
                    </BlogFaqSection>
                </BlogArticleSection>
            </BlogArticleContent>
        </BlogArticlePageShell>
    );
}
