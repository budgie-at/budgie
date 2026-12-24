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
import { PageLangParam, initLingui } from '../../../../i18n/init-lingui';
import { Badge } from '../../../../ui/badge';

import { ArticleFigure } from './article-figure/article-figure';
import { ARTICLE_METADATA } from './metadata';

export const generateMetadata = createBlogGenerateMetadata(ARTICLE_METADATA);

export default async function ApplePayShortcutsInstructionsArticle(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    return (
        <BlogArticlePageShell article={ARTICLE_METADATA} lang={lang}>
            <BlogArticleHero article={ARTICLE_METADATA} locale={lang}>
                <Link
                    className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground mb-8 transition-colors"
                    href={`/${lang}/blog`}
                >
                    <Trans>← Back to Blog</Trans>
                </Link>

                <BlogBreadcrumbs>
                    <BlogBreadcrumbLink href={`/${lang}`} position={1}>
                        <Trans>Home</Trans>
                    </BlogBreadcrumbLink>
                    <BlogBreadcrumbLink href={`/${lang}/blog`} position={2}>
                        <Trans>Blog</Trans>
                    </BlogBreadcrumbLink>
                    <BlogBreadcrumbCurrent position={3}>
                        <Trans>Apple Pay Expense Capture with iOS Shortcuts</Trans>
                    </BlogBreadcrumbCurrent>
                </BlogBreadcrumbs>

                <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight mb-6">
                    <Trans>How to Set Up Apple Pay Capture with Shortcuts</Trans>
                </h1>

                <p className="text-lg md:text-xl text-muted-foreground mb-6">
                    <Trans>
                        Turn every eligible Apple Pay tap into a ready-to-review entry in Budgie using a single iOS Shortcuts automation. No
                        bank login or cloud relay is required: the payment fields pass straight from Wallet to your local-first ledger on
                        your iPhone.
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
                                <Trans>Apple Pay</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>Shortcuts</Trans>
                            </Badge>
                            <Badge variant="secondary">
                                <Trans>iOS automation</Trans>
                            </Badge>
                        </>
                    }
                />
            </BlogArticleHero>

            <BlogArticleContent>
                <BlogArticleSection>
                    <BlogArticleProse>
                        <Trans>
                            Manual{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/expense-tracking`}>
                                expense tracking
                            </Link>{' '}
                            usually breaks down at the checkout counter when you tap your phone and rush out the door. Waiting days for a
                            bank statement leaves gaps in your budget, while handing over banking credentials to a cloud aggregator trades
                            away privacy. Apple&apos;s Transaction trigger in Shortcuts closes that gap locally by passing the amount,
                            merchant, and card straight to Budgie the moment a tap completes.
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
                                <strong>One automation covers every card:</strong> Select all your Apple Pay cards inside a single personal
                                automation set to Run Immediately.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Review protects your ledger:</strong> Captured taps land in a review inbox first so you can confirm
                                the category, edit details, or skip duplicates before reports update.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Works offline on iPhone:</strong> Shortcuts hands the event directly to Budgie on your device, even
                                in subway stations or airplane mode.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>No Wallet history access:</strong> Budgie never reads past Apple Wallet records and receives only
                                the future payment fields you connect in Shortcuts.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Quick setup checklist</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList ordered>
                        <BlogArticleListItem>
                            <Trans>Use an iPhone with Apple Pay configured and the Apple Shortcuts app installed.</Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>Open Budgie and turn on Apple Pay capture in Settings.</Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                Create one personal automation with the Transaction trigger, select your cards, and set it to Run
                                Immediately.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>Add the Budgie action and bind Amount, Merchant, and Card from Shortcut Input variables.</Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>Make one small test purchase and verify the captured row inside Budgie.</Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <ArticleFigure
                        alt={t(i18n)`Budgie Apple Pay capture settings screen`}
                        caption={
                            <Trans>Start in Budgie Settings. Apple Pay capture must be enabled before Shortcuts sends payments.</Trans>
                        }
                        src="/images/apple-pay-shortcuts-instructions/apple-pay-capture-settings-screen.png"
                    />
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Set up Budgie first</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Open Budgie, go to Settings, then open Apple Pay Capture and switch it on. You do not have to hardcode a single
                            account: when a payment arrives, Budgie matches the card name automatically and falls back to your default
                            account if no card match is found.
                        </Trans>
                    </BlogArticleProse>

                    <ArticleFigure
                        alt={t(i18n)`Budgie Apple Pay capture setup screen`}
                        caption={<Trans>The setup screen lists the three steps to complete in Shortcuts.</Trans>}
                        src="/images/apple-pay-shortcuts-instructions/apple-pay-capture-setup-screen.png"
                    />
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Create the Shortcuts automation</Trans>
                    </BlogArticleHeading>

                    <ArticleFigure
                        alt={t(
                            i18n
                        )`Create one iOS Shortcuts automation so future eligible Apple Pay taps can arrive in Budgie for review.`}
                        caption={
                            <Trans>
                                Create one iOS Shortcuts automation so future eligible Apple Pay taps can arrive in Budgie for review.
                            </Trans>
                        }
                        src="/images/apple-pay-shortcuts-instructions/apple-pay-shortcuts-automation-flow.webp"
                    />

                    <BlogArticleProse>
                        <Trans>
                            Open Apple Shortcuts, switch to the Automation tab, and create a new personal automation using the Transaction
                            trigger. Select every card you regularly tap with Apple Pay and choose Run Immediately so you are not asked to
                            approve the shortcut at every register. One automation covers all selected cards.
                        </Trans>
                    </BlogArticleProse>

                    <ArticleFigure
                        alt={t(i18n)`Illustration of selecting the Wallet transaction trigger in Shortcuts`}
                        caption={
                            <Trans>Illustration: choose the Wallet transaction trigger so iOS starts the automation after a payment.</Trans>
                        }
                        src="/images/apple-pay-shortcuts-instructions/shortcuts-trigger-selection.webp"
                    />

                    <BlogArticleSubheading>
                        <Trans>Add the Budgie action</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            In the action picker, search for Budgie and select Capture Apple Pay transaction. Bind Amount, Merchant, and
                            Card to the dynamic Shortcut Input tokens provided by the Transaction trigger. Currency is optional and detected
                            automatically; leave the optional Account field blank unless you want every tap pinned to one specific Budgie
                            account.
                        </Trans>
                    </BlogArticleProse>

                    <ArticleFigure
                        alt={t(i18n)`Illustration of binding Wallet transaction fields to the Budgie action`}
                        caption={
                            <Trans>
                                Illustration: pass the Wallet transaction fields into the Budgie action instead of typing fixed values.
                            </Trans>
                        }
                        src="/images/apple-pay-shortcuts-instructions/shortcuts-action-binding.webp"
                    />

                    <BlogArticleSubheading>
                        <Trans>Save the automation</Trans>
                    </BlogArticleSubheading>

                    <BlogArticleProse>
                        <Trans>
                            Review the bound variables, disable extra confirmation prompts where iOS permits, and tap Done. The automation
                            applies only to future eligible Apple Pay taps made after saving.
                        </Trans>
                    </BlogArticleProse>

                    <ArticleFigure
                        alt={t(i18n)`Illustration of saving the Apple Pay Shortcuts automation`}
                        caption={<Trans>Illustration: save the personal automation after the Budgie action is connected.</Trans>}
                        src="/images/apple-pay-shortcuts-instructions/shortcuts-save-automation.webp"
                    />
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Verify the first payment</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Make a quick small purchase with Apple Pay—such as a coffee or transit ticket—after saving the automation. Open
                            Budgie and inspect the pending capture in the review screen before converting it into a regular transaction.
                            Double-check that the merchant name, amount, card label, and matched account look accurate.
                        </Trans>
                    </BlogArticleProse>

                    <ArticleFigure
                        alt={t(i18n)`Budgie Apple Pay capture review screen`}
                        caption={
                            <Trans>
                                Review the first capture in Budgie so duplicates, merchant, amount, account, and card are correct.
                            </Trans>
                        }
                        src="/images/apple-pay-shortcuts-instructions/apple-pay-capture-review-screen.png"
                    />
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Real-world workflow tips</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Apple Pay capture works best as part of a calm daily routine inside Budgie&apos;s{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/offline-first`}>
                                offline-first architecture
                            </Link>
                            . Once taps arrive reliably, combine capture with the rest of your toolkit:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Pair with rules and local AI:</strong> Combine incoming merchant names with{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/features/categorization-rules`}
                                >
                                    categorization rules
                                </Link>{' '}
                                or{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/features/ai-auto-categorization`}
                                >
                                    on-device AI auto-categorization
                                </Link>{' '}
                                so recurring cafes, supermarkets, and transit rides land in the right category with minimal tapping.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Feed your subscription forecast:</strong> Consistent card captures help the{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/features/recurring-payments-calendar`}
                                >
                                    recurring payments calendar
                                </Link>{' '}
                                spot regular monthly charges billed through Apple Pay without manual tracking.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Cover cash and physical cards with receipt scans:</strong> For purchases paid in cash, by physical
                                chip card, or online without Apple Pay, use{' '}
                                <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/receipt-scanning`}>
                                    on-device receipt scanning
                                </Link>{' '}
                                so every receipt stays private and matches existing bank entries without double counting.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Ask Siri after checkout:</strong> Right after logging a tap, check your remaining category or
                                monthly allowance hands-free with{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/features/siri-budget-questions`}
                                >
                                    Siri budget questions
                                </Link>
                                , which stay read-only and respect your PIN lock.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Capture underground or abroad without signal:</strong> Because Shortcuts passes the payment fields
                                directly to Budgie on your iPhone, captures still queue locally when you have no cellular connection.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Privacy and Apple platform limits</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Budgie has zero access to your Apple Wallet history and does not receive a remote feed from Apple. Shortcuts
                            runs locally on your iPhone and hands only the future transaction fields you selected to your local-first Budgie
                            ledger. Keep these iOS boundaries in mind during setup:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                Budgie cannot create or enable the personal automation on your behalf—iOS requires you to save it inside
                                Apple Shortcuts.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                Historical Wallet taps cannot be imported retroactively; only future eligible taps trigger the automation.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                Apple Pay availability, Wallet trigger labels, and Run Immediately options can vary slightly across iOS
                                versions, regions, and card issuers.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                The Shortcuts diagrams shown in this guide are labeled illustrations rather than physical-device photos.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Troubleshooting and frequently asked questions</Trans>
                    </BlogArticleHeading>

                    <BlogFaqSection locale={lang}>
                        <BlogFaqItem question={<Trans>Nothing appeared in Budgie after I tapped. What should I check?</Trans>}>
                            <Trans>
                                Verify four things: Apple Pay capture is switched on inside Budgie Settings, the automation is saved and
                                enabled in Shortcuts, the specific card you tapped is checked under the trigger, and each Wallet Shortcut
                                Input variable is bound to its matching Budgie action field.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>The captured amount or merchant looks wrong. How do I fix it?</Trans>}>
                            <Trans>
                                Reopen the Capture Apple Pay transaction action in Shortcuts and confirm you selected the dynamic Wallet
                                transaction variables (Amount, Merchant, Card) rather than typing sample text or fixed numbers.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Why does Budgie ask me to review captures instead of saving immediately?</Trans>}>
                            <Trans>
                                The review queue stops duplicates—especially if you also use bank sync or CSV imports—and lets you confirm
                                the category, account, and merchant before the entry touches your monthly budget or analytics.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Does Apple Pay capture work when my iPhone is offline?</Trans>}>
                            <Trans>
                                Yes. Wallet triggers and Shortcuts run directly on your iPhone without needing an internet connection, so
                                payments captured on planes, subways, or abroad are waiting in Budgie as soon as you open the app.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Do I need one automation per card?</Trans>}>
                            <Trans>
                                No. You can check all of your Apple Pay cards inside a single Transaction trigger automation. Budgie passes
                                the card name along with each event so it can route each tap to the right account.
                            </Trans>
                        </BlogFaqItem>
                    </BlogFaqSection>
                </BlogArticleSection>
            </BlogArticleContent>
        </BlogArticlePageShell>
    );
}
