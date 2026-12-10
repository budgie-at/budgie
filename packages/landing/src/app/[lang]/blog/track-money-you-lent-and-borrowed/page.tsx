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

export default async function TrackMoneyYouLentAndBorrowedArticle(props: PageLangParam) {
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
                        <Trans>Who owes me? How to track money you lent and borrowed</Trans>
                    </BlogBreadcrumbCurrent>
                </BlogBreadcrumbs>

                <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight mb-6">
                    <Trans>Who owes me? How to track money you lent and borrowed</Trans>
                </h1>

                <p className="text-lg md:text-xl text-muted-foreground mb-6">
                    <Trans>
                        Budgie gives every personal loan its own debt account—showing who owes you, whom you owe, partial repayments as bank
                        transfers arrive, and clean totals on Home without muddying your everyday spending analytics.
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
                                <Trans>debts</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>lending</Trans>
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
                            Personal IOUs almost never settle cleanly in one shot. You cover a friend&apos;s concert ticket, borrow cash
                            from family for an apartment deposit, or spot someone at dinner—and weeks later repayments arrive in fragments
                            across bank cards and cash. A plain text note quickly falls out of date, while a bank statement records only the
                            transfer amount, not the agreement behind it.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            In Budgie,{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/debt-tracking`}>
                                debt and loan tracking
                            </Link>{' '}
                            solves this by treating each personal loan as its own account. Your cash continues flowing through real wallets
                            and cards, while the debt account tracks the target balance, direction, contact, due date, and every linked
                            repayment.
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
                                <strong>Two-way debt accounts:</strong> Create separate balances for money you lent (Owed to you) and money
                                you borrowed (You owe), each in its own currency.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Zero duplicate entry for repayments:</strong> Long-press any synced card transfer or cash income and
                                choose Attach debt to update the remainder immediately.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Clean everyday spending stats:</strong> Loan movements automatically file under Lending or Borrowing
                                so coffee and groceries charts stay honest.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Optional net worth integration:</strong> Toggle Include in Net Worth per debt so receivable loans
                                add to your worth and unpaid debts subtract until settled.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Step 1: create a debt for money lent or borrowed</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList ordered>
                        <BlogArticleListItem>
                            <Trans>Tap the plus button, select Account, and pick Debt Account.</Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                Choose the direction: Lent when money left your pocket and someone owes you back, or Borrowed when someone
                                covered you and you plan to repay them.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>Give the debt a clear title, select its currency, and type the full amount in Target balance.</Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                Optionally attach a person from your phone contacts (strictly for your own label—nothing is messaged or
                                shared) and set an expected return date.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <BlogArticleProse>
                        <Trans>
                            Logging an older arrangement that is already half settled? Fill in the Already returned field (or Already repaid
                            for money you borrowed) so Budgie starts counting from the true remaining balance.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Step 2: connect the starting wallet or bank card</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Right inside the creation sheet, the From account field (or To account for borrowed money) lets you link the
                            card or cash wallet where the funds moved. Picking that account records a real expense or income filed under
                            Lending or Borrowing, keeping your card balance accurate from the first second.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Leave the source account blank if the money changed hands before you started using Budgie—the debt opens as a
                            clean balance without creating backdated card entries. On the other hand, if a synced bank deposit is actually a
                            loan you just received, long-press that incoming row, choose Attach debt, and tap New borrowed debt to open and
                            link the debt in one move.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Step 3: attach partial repayments as transfers arrive</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            When a friend pays back half in cash and sends the rest weeks later by card, those payments show up normally in
                            your accounts. Rather than logging a duplicate entry, press and hold any repayment in the transaction list to
                            open the{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/features/transaction-long-press-menu`}
                            >
                                transaction long-press menu
                            </Link>
                            , tap Attach debt, and pick the matching loan.
                        </Trans>
                    </BlogArticleProse>

                    <FeaturePageMedia>
                        <AppShot
                            alt={t(
                                i18n
                            )`Budgie transaction list with a long-press menu open on a transaction, showing the Attach debt action`}
                            locale={lang}
                            scene="transaction-long-press-menu-1"
                            sizes="(min-width: 768px) 19rem, 17rem"
                            slug="transaction-long-press-menu"
                        />
                    </FeaturePageMedia>

                    <BlogArticleProse>
                        <Trans>
                            You can also open the transaction screen directly and pick from your open debts, each listed with its running
                            total so nothing gets mixed up.
                        </Trans>
                    </BlogArticleProse>

                    <FeaturePageMedia>
                        <AppShot
                            alt={t(i18n)`Budgie income transaction screen with a debt picker listing a lent debt and a borrowed debt`}
                            locale={lang}
                            scene="debt-tracking-3"
                            sizes="(min-width: 768px) 19rem, 17rem"
                            slug="debt-tracking"
                        />
                    </FeaturePageMedia>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Money you lent:</strong> Attaching an incoming transfer counts as a repayment reducing what is owed;
                                attaching a second expense adds to what they owe you.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Money you borrowed:</strong> Attaching an expense reduces your debt; attaching another incoming
                                deposit increases the borrowed balance.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Smart category defaults:</strong> Uncategorized rows automatically take Lending or Borrowing,
                                whereas any category you already assigned stays untouched.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Quick undo:</strong> Linked the wrong transfer? Open the transaction and tap Detach debt anytime.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Step 4: monitor progress, due dates, and overpayments</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Open any debt account to see the exact remainder at the top—To receive for loans you gave out, or To repay for
                            money you owe—alongside completion percentage, total repaid, target total, and the full timeline of linked
                            transactions. If someone sends back slightly more than borrowed, the balance stops cleanly at zero and labels
                            the extra under Overpaid so settling the difference is unambiguous.
                        </Trans>
                    </BlogArticleProse>

                    <FeaturePageMedia>
                        <AppShot
                            alt={t(
                                i18n
                            )`Budgie debt screen showing the amount still to receive, the percentage returned, and the returned and lent totals`}
                            locale={lang}
                            scene="debt-tracking-2"
                            sizes="(min-width: 768px) 19rem, 17rem"
                            slug="debt-tracking"
                        />
                    </FeaturePageMedia>

                    <BlogArticleProse>
                        <Trans>
                            Back on Home, Budgie separates active obligations into two clear groups—You owe and Owed to you—with subtotals
                            and progress bars. Any return date within a month counts down the days automatically, and overdue balances turn
                            red so nothing slips quietly off your radar. Bank store{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/blog/pay-in-parts-purchases`}>
                                pay-in-parts purchase plans
                            </Link>{' '}
                            sit cleanly alongside personal debts under You owe as well.
                        </Trans>
                    </BlogArticleProse>

                    <FeaturePageMedia>
                        <AppShot
                            alt={t(
                                i18n
                            )`Budgie home screen with the You owe and Owed to you debt sections, each with a subtotal and progress`}
                            locale={lang}
                            scene="debt-tracking-1"
                            sizes="(min-width: 768px) 19rem, 17rem"
                            slug="debt-tracking"
                        />
                    </FeaturePageMedia>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Splitting group bills, transfers, and family accounts</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Not every shared payment starts as a standalone loan. Knowing when to use each tool keeps your ledger tidy:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Covering a shared dinner or group receipt</Trans>
                    </BlogArticleSubheading>
                    <BlogArticleProse>
                        <Trans>
                            Suppose you pay a €90 restaurant bill where €30 was your meal and €60 belongs to two friends paying you back
                            later. Use{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/split-transactions`}>
                                split transactions
                            </Link>{' '}
                            to file your €30 share under Dining while assigning the €60 remainder under Lending—then attach their €60
                            repayment transfers to a Lent debt so your Dining report reflects only what you personally ate.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Moving money between your own cards vs lending</Trans>
                    </BlogArticleSubheading>
                    <BlogArticleProse>
                        <Trans>
                            Moving funds between two accounts you own is never a loan. Record self-transfers using{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/account-transfers`}>
                                account transfers
                            </Link>{' '}
                            so neither side looks like lending or spending, reserving debt accounts strictly for money owed to or by other
                            people.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Managing recurring household expenses with a partner</Trans>
                    </BlogArticleSubheading>
                    <BlogArticleProse>
                        <Trans>
                            If you and a partner split rent and groceries every week, tracking dozens of micro-IOUs gets tiring. With{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/family-sharing`}>
                                family sharing
                            </Link>
                            , you can share specific joint accounts and budgets over iCloud while keeping private accounts separate, saving
                            debt accounts for true one-off loans.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Keeping spending reports clean and net worth accurate</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Loan disbursements and repayments use the dedicated Lending and Borrowing categories rather than Groceries or
                            Travel, making it effortless to filter them out when reviewing real lifestyle costs. Once a debt reaches zero,
                            Budgie marks it settled and clears it off Home automatically; you can also archive old records anytime under
                            account settings via{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/account-management`}>
                                account management
                            </Link>
                            .
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            New debts stay excluded from your{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/net-worth-tracker`}>
                                net worth tracker
                            </Link>{' '}
                            by default so speculative IOUs never inflate your wealth. Flip Include in Net Worth on for reliable debts: money
                            owed to you adds to your total, money you owe subtracts, and every attached repayment moves that impact smoothly
                            toward zero.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Frequently Asked Questions</Trans>
                    </BlogArticleHeading>

                    <BlogFaqSection locale={lang}>
                        <BlogFaqItem question={<Trans>Does the person who owes me need to install Budgie?</Trans>}>
                            <Trans>
                                No. Debt accounts live privately in your own ledger. Selecting a contact simply attaches a friendly name on
                                your device and never sends invitations or messages.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Do loans and repayments distort my monthly spending categories?</Trans>}>
                            <Trans>
                                Lending and Borrowing categories separate loan cashflows from groceries, rent, and dining. Pairing split
                                transactions with debt accounts ensures only your own share of a group bill hits everyday spending charts.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>How do I log partial repayments that arrive weeks apart?</Trans>}>
                            <Trans>
                                Long-press each incoming bank transfer or cash entry as it arrives and tap Attach debt. Every attached row
                                updates the remaining balance and percent repaid automatically.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Can I track an older debt in a foreign currency?</Trans>}>
                            <Trans>
                                Yes. Create the debt in the exact currency you agreed upon, leave the source account blank if the money
                                moved before you started using Budgie, and enter any amount already returned so only the true remainder is
                                tracked.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Should I include personal debts in my net worth?</Trans>}>
                            <Trans>
                                Enable Include in Net Worth on money you owe and on loans you reliably expect back. Keep uncertain IOUs
                                toggled off so your headline net worth reflects dependable funds.
                            </Trans>
                        </BlogFaqItem>
                    </BlogFaqSection>
                </BlogArticleSection>
            </BlogArticleContent>
        </BlogArticlePageShell>
    );
}
