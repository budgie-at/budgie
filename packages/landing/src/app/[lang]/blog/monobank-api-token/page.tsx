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

export default async function MonobankApiTokenArticle(props: PageLangParam) {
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
                        <Trans>Monobank API token</Trans>
                    </BlogBreadcrumbCurrent>
                </BlogBreadcrumbs>

                <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold tracking-tight mb-6">
                    <Trans>Monobank API Token: Setup, Read-Only Security &amp; Sync Limits</Trans>
                </h1>

                <p className="text-lg md:text-xl text-muted-foreground mb-6">
                    <Trans>
                        Create a read-only personal token at api.monobank.ua, link every card and jar directly from your phone without a
                        data broker, understand Monobank&apos;s rate limits, and rotate access cleanly whenever needed.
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
                                <Trans>bank sync</Trans>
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
                            A Monobank API token is a personal read-only access credential generated inside Monobank&apos;s official portal
                            at <code>api.monobank.ua</code> after scanning a QR code with your Monobank app. Paste that single token into
                            Budgie once and your phone fetches card balances, jars, and transaction history directly from Monobank—with zero
                            Budgie servers or third-party aggregators sitting in the middle.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Because the token never leaves your device except when your phone talks straight to Monobank, you keep full
                            control over permissions, history depth, and revocation. See the complete feature architecture on{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/monobank-sync`}>
                                Monobank sync
                            </Link>{' '}
                            and our{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/privacy`}>
                                zero-server privacy overview
                            </Link>
                            .
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Quick Summary: Token Permissions &amp; Architecture</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Strictly read-only access:</strong> Personal tokens expose balances, cards, jars, and statements;
                                Monobank offers no payment, transfer, or card-control capability through this token.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>One token across your profile:</strong> Link UAH, USD, and EUR cards alongside savings jars under a
                                single connection, toggling any account individually.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Direct phone-to-bank path:</strong> Unlike cloud trackers discussed in{' '}
                                <Link
                                    className="font-semibold underline underline-offset-4"
                                    href={`/${lang}/blog/cloud-budgeting-privacy-risks`}
                                >
                                    cloud budgeting privacy risks
                                </Link>
                                , Budgie operates no relay server for your token.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Built around Monobank&apos;s 60-second limit:</strong> Statements load at up to 31 days per request
                                once per minute, handled automatically while you pick your preferred lookback window.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Read-Only Permissions &amp; Eligibility</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Monobank issues personal access tokens exclusively to adult customers aged 16 and above; children&apos;s cards
                            appear under the parent&apos;s token if managed from their profile. Before generating a credential, verify what
                            the token allows: it can list cards, jars, balances, and historical statement lines, and nothing else. It cannot
                            initiate P2P transfers, alter credit limits, open deposits, or modify card settings.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Still, treat your token like a private financial statement key: anyone holding that string could inspect your
                            purchase history. Never share screenshots of it or paste it into public chats. If you use multiple devices, each
                            phone can either connect independently with the token or sync your ledger privately through your personal iCloud
                            on iOS without exposing your credential to third-party servers.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Generating and Linking Your Token in Two Minutes</Trans>
                    </BlogArticleHeading>

                    <BlogArticleSubheading>
                        <Trans>Open the Monobank Connector &amp; Scan api.monobank.ua</Trans>
                    </BlogArticleSubheading>
                    <BlogArticleProse>
                        <Trans>
                            Inside Budgie, tap New Account (or follow onboarding) and select Monobank under Account Sync. Tapping{' '}
                            <strong>Get API Token</strong> opens <code>api.monobank.ua</code> directly, or you can load that address on a
                            laptop screen to scan Monobank&apos;s login QR code faster with your mobile app.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleSubheading>
                        <Trans>Create, Copy, and Paste Privately</Trans>
                    </BlogArticleSubheading>
                    <BlogArticleProse>
                        <Trans>
                            Once authenticated on Monobank&apos;s portal, generate your personal token, copy it, and return to Budgie. The
                            paste button beside the masked input inserts it straight from your clipboard without displaying characters on
                            screen, then <strong>Fetch Accounts</strong> retrieves your profile.
                        </Trans>
                    </BlogArticleProse>

                    <figure className="mx-auto my-4 w-full max-w-[18rem]">
                        <AppShot
                            alt={t(
                                i18n
                            )`Budgie Connect Monobank screen with the Get API Token button, three setup steps and the masked token field`}
                            locale={lang}
                            scene="no-bank-login-budget-app-1"
                            sizes="18rem"
                            slug="no-bank-login-budget-app"
                        />
                        <figcaption className="mt-3 text-center text-sm text-muted-foreground">
                            <Trans>Generate your personal token on Monobank&apos;s portal, then paste it into the masked field.</Trans>
                        </figcaption>
                    </figure>

                    <BlogArticleSubheading>
                        <Trans>Select Cards &amp; Savings Jars</Trans>
                    </BlogArticleSubheading>
                    <BlogArticleProse>
                        <Trans>
                            Budgie displays every Monobank card first and your savings jars in a dedicated group underneath. Enable the
                            cards and jars you actively track—or tap Select all—and press Continue. Every selected item becomes an
                            independent account grouped under one{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/features/bank-integration-management`}
                            >
                                unified bank connection
                            </Link>
                            .
                        </Trans>
                    </BlogArticleProse>

                    <figure className="mx-auto my-4 w-full max-w-[18rem]">
                        <AppShot
                            alt={t(i18n)`Monobank cards and jars listed in Budgie with individual balances and sync switches`}
                            locale={lang}
                            scene="monobank-sync-1"
                            sizes="18rem"
                            slug="monobank-sync"
                        />
                        <figcaption className="mt-3 text-center text-sm text-muted-foreground">
                            <Trans>Cards and jars share one token while keeping individual pause switches.</Trans>
                        </figcaption>
                    </figure>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Understanding Monobank Rate Limits &amp; History Depth</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Monobank enforces a strict rate limit on personal tokens: one statement request every 60 seconds, with each
                            response capped at 31 days per account. Because Budgie paces requests respectfully inside your device, initial
                            import duration scales linearly with the lookback range and number of accounts selected:
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>1 month:</strong> Roughly one minute per card or jar.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>3 months (default):</strong> About three minutes per account—ideal for calibrating a baseline budget
                                quickly.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>6 or 12 months:</strong> Roughly six to twelve minutes per account; leaving Budgie active in the
                                foreground finishes multi-month pulls fastest.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Whole history or forward-only:</strong> Multi-year accounts can take hours in the background;
                                forward-only skips historical downloads and records purchases from today onward.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>

                    <BlogArticleProse>
                        <Trans>
                            Once initial sync completes, continue reading our{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/blog/monobank-expense-tracking`}>
                                Monobank expense tracking workflow
                            </Link>{' '}
                            to automate merchant categories, rules, jars, and budgets, or explore every bank option on the{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/bank-sync`}>
                                bank sync hub
                            </Link>
                            .
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Token Lifecycle: Rotation, Revocation &amp; Re-Sync Windows</Trans>
                    </BlogArticleHeading>

                    <BlogArticleProse>
                        <Trans>
                            Your credential sits inside Budgie&apos;s on-device storage and is transmitted solely to Monobank when fetching
                            updates. If you ever suspect a token leaked, open <code>api.monobank.ua</code>, revoke or reissue the token
                            there, then open your Monobank connection settings in Budgie, tap <strong>Change</strong> next to API Token,
                            paste the replacement, and re-enable sync. All linked cards, jars, categories, and historical edits stay intact.
                        </Trans>
                    </BlogArticleProse>

                    <BlogArticleProse>
                        <Trans>
                            Need to refresh a recent hold or corrected merchant line without resetting years of history? Use{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/bank-resync-window`}>
                                windowed re-sync
                            </Link>{' '}
                            to re-fetch the last 7, 30, or 90 days cleanly—preserving your manual tags, comments, and categories.
                        </Trans>
                    </BlogArticleProse>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Fixing Sync Failures &amp; Paused Connections</Trans>
                    </BlogArticleHeading>

                    <BlogArticleList>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Account shows Sync Failed:</strong> Repeated rejected requests (usually after revoking a token on
                                Monobank&apos;s portal) pause the integration automatically. Rotate the token in Monobank settings inside
                                Budgie and switch sync back on.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Backfill appears stuck between months:</strong> Monobank throttles requests to once per 60 seconds
                                per window. Budgie waits out each cooldown automatically—keep the app open briefly to accelerate long pulls.
                            </Trans>
                        </BlogArticleListItem>
                        <BlogArticleListItem>
                            <Trans>
                                <strong>Missing a newly opened jar or card:</strong> Open your existing Monobank connection under Bank
                                Connections instead of pasting the token a second time to enable the new account.
                            </Trans>
                        </BlogArticleListItem>
                    </BlogArticleList>
                </BlogArticleSection>

                <BlogArticleSection>
                    <BlogArticleHeading>
                        <Trans>Frequently Asked Questions</Trans>
                    </BlogArticleHeading>

                    <BlogFaqSection locale={lang}>
                        <BlogFaqItem question={<Trans>Does rotating my Monobank token wipe existing transactions or budgets?</Trans>}>
                            <Trans>
                                No. Updating the token inside your existing Monobank connection preserves every card, jar, historical
                                transaction, rule, and category edit on your phone.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Can a Monobank API token transfer money or change card limits?</Trans>}>
                            <Trans>
                                No. Monobank&apos;s personal API only permits reading account balances, jars, and statement history. Payment
                                actions are not supported by personal tokens.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Why does loading a full year of history take longer than three months?</Trans>}>
                            <Trans>
                                Monobank restricts statement queries to one request per minute covering up to 31 days per account. Three
                                months per card takes roughly three minutes, while twelve months takes about twelve minutes per card.
                            </Trans>
                        </BlogFaqItem>

                        <BlogFaqItem question={<Trans>Can I revoke access immediately if I lose my phone?</Trans>}>
                            <Trans>
                                Yes. Sign in to api.monobank.ua from any browser using your Monobank app and deactivate or regenerate your
                                token at any moment to cut off statement access immediately.
                            </Trans>
                        </BlogFaqItem>
                    </BlogFaqSection>
                </BlogArticleSection>
            </BlogArticleContent>
        </BlogArticlePageShell>
    );
}
