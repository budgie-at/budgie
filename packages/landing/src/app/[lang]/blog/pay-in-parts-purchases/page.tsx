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
import { AppShot } from '../../../../generic/component/app-shot/app-shot';
import { PageLangParam, initLingui } from '../../../../i18n/init-lingui';
import { Badge } from '../../../../ui/badge';

import { ARTICLE_METADATA } from './metadata';

export const generateMetadata = createBlogGenerateMetadata(ARTICLE_METADATA);

export default async function PayInPartsPurchasesArticle(props: PageLangParam) {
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
                        <Trans>Pay-in-parts purchases</Trans>
                    </BlogBreadcrumbCurrent>
                </BlogBreadcrumbs>

                <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight mb-6">
                    <Trans>How to Track Pay-in-Parts Purchases from Monobank and PrivatBank</Trans>
                </h1>

                <p className="text-lg md:text-xl text-muted-foreground mb-6">
                    <Trans>
                        Convert the first card charge into an installment plan in Budgie once, and every future monthly part attaches itself
                        automatically—so you always see what remains owed without double-counting your monthly budget.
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
                                <Trans>installments</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>monobank</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>privatbank</Trans>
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
                            Buying a laptop, appliance, or phone in parts creates an awkward blind spot in normal expense tracking. Your
                            bank statement shows only the installment charged today, while the remaining commitment stays hidden until next
                            month&apos;s billing date hits your card.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Recording the full sticker price upfront breaks this month&apos;s category limits; logging only individual parts
                            leaves you guessing how many months remain. Budgie&apos;s{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/installment-tracking`}>
                                installment tracking
                            </Link>{' '}
                            solves both problems by pairing a remaining debt plan with your real monthly card charges.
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
                                <strong>Convert the first payment once:</strong> Long-press the initial charge and tap Pay in parts to pick
                                the installment count, total, and optional fee.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Monthly cashflow stays accurate:</strong> Each card charge counts in your monthly budget on the date
                                it actually leaves your account, never as one giant day-one spike.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Automatic Monobank matching:</strong> Subsequent Monobank Pay in Parts charges, plus early
                                repayments and refunds, match back to the open plan after each sync.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Clear balance visibility:</strong> Open installment plans sit under You owe on Home with progress,
                                remaining balance, and the next payment date.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Full sticker price vs monthly cashflow impact</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            With Monobank Pay in Parts, a store splits the purchase into up to 24 scheduled charges: the first part is
                            deducted at checkout, and the remaining parts pull automatically on the same day each month. Keeping the
                            merchant&apos;s base term carries no extra fee, while extending the schedule adds bank interest. PrivatBank Pay
                            in Parts follows a similar pattern, allowing online partner checkouts to extend up to twice the store term and
                            up to 25 payments for a monthly fee.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            When managing a household budget, mixing up total obligation with monthly cashflow causes two mistakes. If you
                            enter the full 12-month phone price as one October expense, your Electronics budget looks blown for a single
                            month even though only one-twelfth left your card. Conversely, if you ignore the unpaid parts, your free cash
                            looks artificially high. Keeping the remaining obligation in a debt plan while letting each installment sit in
                            the month it actually clears keeps both views honest.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>One rule first: turn the purchase into a plan by hand once</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Budgie does not guess whether a brand-new purchase is a one-off buy or an installment contract. The very first
                            charge arrives like any regular expense. Once you convert that first charge into a plan—a quick five-step
                            flow—the app takes over tracking future installments as they land.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Step by step: turn a purchase into a plan</Trans>
                    </BlogArticleHeading>

                    <BlogArticleSubheading>
                        <Trans>1. Find the first payment</Trans>
                    </BlogArticleSubheading>
                    <BlogArticleProse>
                        <Trans>
                            Open your transaction list and locate the initial installment dated on purchase day. It may have arrived through{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/monobank-sync`}>
                                Monobank sync
                            </Link>
                            , an imported{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/privatbank-import`}>
                                PrivatBank statement
                            </Link>
                            , or a manual entry.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>2. Long-press it and choose Pay in parts</Trans>
                    </BlogArticleSubheading>
                    <BlogArticleProse>
                        <Trans>
                            Press and hold the row to open the{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/features/transaction-long-press-menu`}
                            >
                                transaction long-press menu
                            </Link>{' '}
                            and pick Pay in parts (also available in the top menu on the transaction screen). The option appears for any
                            single-category expense not already tied to a debt or merged transaction.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>3. Pick the number of payments</Trans>
                    </BlogArticleSubheading>
                    <BlogArticleProse>
                        <Trans>
                            Select 2, 3, 4, 6, 10, 12, or 24 payments (three are highlighted initially). Budgie multiplies your first charge
                            to preview the plan total and displays a timeline showing the first and final payment months.
                        </Trans>
                    </BlogArticleProse>

                    <figure className="mx-auto my-4 w-full max-w-[18rem]">
                        <AppShot
                            alt={t(i18n)`Budgie Pay in parts sheet with three payments selected, the plan total and the payment timeline`}
                            locale={lang}
                            scene="installment-tracking-1"
                            sizes="18rem"
                            slug="installment-tracking"
                        />
                        <figcaption className="mt-3 text-center text-sm text-muted-foreground">
                            <Trans>The Pay in parts sheet: number of payments, total, timeline and fee.</Trans>
                        </figcaption>
                    </figure>

                    <BlogArticleSubheading>
                        <Trans>4. Check the total and any bank fee</Trans>
                    </BlogArticleSubheading>
                    <BlogArticleProse>
                        <Trans>
                            If your bank quoted a higher total because you stretched the term or added a commission, tap the total and enter
                            the exact contract sum. You can also tap Fee 0% and enter the bank&apos;s percentage fee to view the fee share
                            explicitly; the plan always anchors to the total you confirmed.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>5. Name the plan and create it</Trans>
                    </BlogArticleSubheading>
                    <BlogArticleProse>
                        <Trans>
                            The plan defaults to the merchant or purchase title, which you can rename to the exact item—such as &ldquo;Work
                            Laptop&rdquo; or &ldquo;Winter Tires.&rdquo; Tap Create plan to open your live schedule immediately.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>What you see on the plan and Home screen</Trans>
                    </BlogArticleHeading>
                    <BlogArticleProse>
                        <Trans>
                            Inside the plan view, you see the balance left to pay, how much you have already settled, the contract total,
                            and completion percentage. Beneath that summary, a line such as 2 of 3 paid highlights the next due date and
                            expected amount alongside every linked installment row.
                        </Trans>
                    </BlogArticleProse>

                    <figure className="mx-auto my-4 w-full max-w-[18rem]">
                        <AppShot
                            alt={t(
                                i18n
                            )`Budgie installment plan screen with the amount left to pay, two of three payments paid and the next payment`}
                            locale={lang}
                            scene="installment-tracking-2"
                            sizes="18rem"
                            slug="installment-tracking"
                        />
                        <figcaption className="mt-3 text-center text-sm text-muted-foreground">
                            <Trans>The plan screen: left to pay, paid so far and the next payment.</Trans>
                        </figcaption>
                    </figure>

                    <BlogArticleProse>
                        <Trans>
                            On Home, every open installment plan sits under You owe alongside your other{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/debt-tracking`}>
                                debts
                            </Link>
                            . Each card shows the remaining balance out of the total plus the upcoming payment amount and date at a glance.
                        </Trans>
                    </BlogArticleProse>

                    <figure className="mx-auto my-4 w-full max-w-[18rem]">
                        <AppShot
                            alt={t(i18n)`Budgie Home screen with an installment plan under You owe showing the next payment`}
                            locale={lang}
                            scene="installment-tracking-3"
                            sizes="18rem"
                            slug="installment-tracking"
                        />
                        <figcaption className="mt-3 text-center text-sm text-muted-foreground">
                            <Trans>Open plans on Home, under You owe.</Trans>
                        </figcaption>
                    </figure>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Monobank auto-matching and edge cases</Trans>
                    </BlogArticleHeading>
                    <BlogArticleProse>
                        <Trans>
                            After every Monobank sync or statement import, Budgie scans open installment plans. Using the day of the month
                            from your first payment, it checks the same account within a three-day window for a matching amount and
                            title—and for Monobank Pay in Parts, recognizes the bank&apos;s own monthly installment entries directly. When a
                            single unambiguous match exists, it attaches automatically; if multiple identical amounts appear on the same
                            day, Budgie leaves them untouched instead of guessing. Read more on how synced card flows work in{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/blog/monobank-expense-tracking`}>
                                tracking Monobank spending automatically
                            </Link>
                            .
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Manual or missed payments:</strong> Long-press any unlinked charge, tap Attach debt, and pick the
                                plan to connect it immediately.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Starting a plan mid-way:</strong> If you convert a later installment instead of the first one,
                                Budgie checks back on that account a month at a time for matching earlier charges and pulls them into the
                                plan.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Early payoff in Monobank:</strong> When you clear the remaining installments ahead of schedule,
                                Monobank&apos;s early repayment transaction attaches to the plan and marks it paid off.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Item return or cancellation:</strong> Link the incoming refund to the purchase and Budgie closes the
                                plan cleanly at the amount actually paid.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Updated bank terms:</strong> Edit the plan anytime to adjust its name, total, or payment count down
                                to one more than the payments already recorded.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Avoiding double-counting in budgets, calendar, and net worth</Trans>
                    </BlogArticleHeading>
                    <BlogArticleProse>
                        <Trans>
                            Creating a plan never injects a duplicate expense for the full sticker price. Each monthly payment remains an
                            ordinary expense in its chosen category on the day it cleared, so your{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/budget-planning`}>
                                monthly budget planning
                            </Link>{' '}
                            and{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/features/recurring-payments-calendar`}
                            >
                                recurring payments calendar
                            </Link>{' '}
                            reflect real monthly cash outflows rather than inflated totals.
                        </Trans>
                    </BlogArticleProse>
                    <BlogArticleProse>
                        <Trans>
                            Meanwhile, the plan itself works like a structured liability under You owe. If you opt to include debts inside
                            your{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/net-worth-tracker`}>
                                net worth tracker
                            </Link>
                            , only the unpaid remainder reduces your net worth—shrinking automatically with every monthly installment until
                            it reaches zero. For loans between friends or family rather than bank store plans, see our companion guide on{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/blog/track-money-you-lent-and-borrowed`}
                            >
                                tracking money you lent and borrowed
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
                        <BlogFaqItem question={<Trans>Does Budgie detect pay-in-parts purchases automatically from day one?</Trans>}>
                            <Trans>
                                No. You convert the first payment into a plan once with Pay in parts. From that point forward, Budgie
                                matches and attaches subsequent monthly installments automatically on sync or import.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Which transaction should I convert into the installment plan?</Trans>}>
                            <Trans>
                                Choose the first installment charged on the day you bought the item. If you only start tracking mid-plan,
                                you can also convert a newer payment and let Budgie sweep matching prior months from the same account.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Will converting a purchase count the full price twice in my budget?</Trans>}>
                            <Trans>
                                No. Only the individual card charges count toward your monthly category spending as they clear. The plan
                                card tracks the remaining payoff balance without adding extra expenses.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>How do I record a Monobank or PrivatBank installment that charges a fee?</Trans>}>
                            <Trans>
                                Enter the full bank contract total (principal plus fees) in the Pay in parts sheet and optionally input the
                                percentage fee under Fee 0%. The plan follows the exact total you typed.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Can I track installment plans from other banks or stores too?</Trans>}>
                            <Trans>
                                Yes. Any single-category expense not already tied to a debt—whether synced, imported from a statement, or
                                logged manually—can become an installment plan.
                            </Trans>
                        </BlogFaqItem>
                    </BlogFaqSection>
                </BlogArticleSection>
            </BlogArticleContent>
        </BlogArticlePageShell>
    );
}
