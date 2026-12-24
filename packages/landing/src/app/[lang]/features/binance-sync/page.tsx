/* eslint-disable max-lines-per-function */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { ArrowSwapHorizontal, Eye, Key, Repeat, Wallet } from 'reicon-react';

import { FeatureBenefits } from '../../../../feature/component/feature-benefits/feature-benefits';
import { FeatureBreadcrumbs } from '../../../../feature/component/feature-breadcrumbs/feature-breadcrumbs';
import { FeatureDetails } from '../../../../feature/component/feature-details/feature-details';
import { FeatureFaq } from '../../../../feature/component/feature-faq/feature-faq';
import { FeaturePageHero } from '../../../../feature/component/feature-page-hero/feature-page-hero';
import { FeaturePageShell } from '../../../../feature/component/feature-page-shell/feature-page-shell';
import { FeatureProof } from '../../../../feature/component/feature-proof/feature-proof';
import { FeatureStory } from '../../../../feature/component/feature-story/feature-story';
import { FeatureVersus } from '../../../../feature/component/feature-versus/feature-versus';
import { createFeatureGenerateMetadata } from '../../../../feature/utils/create-feature-generate-metadata.util';
import { PageLangParam, initLingui } from '../../../../i18n/init-lingui';

import { FEATURE_METADATA } from './metadata';

export const generateMetadata = createFeatureGenerateMetadata(FEATURE_METADATA);

export default async function BinanceSyncFeaturePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    const featureName = i18n._(FEATURE_METADATA.name);
    const firstShotAlt = t(
        i18n
    )`Budgie Connect Binance screen with a Get API Key row, four numbered setup instructions and empty API key and secret fields`;

    return (
        <FeaturePageShell lang={lang} meta={FEATURE_METADATA}>
            <FeaturePageHero
                breadcrumbs={<FeatureBreadcrumbs current={featureName} locale={lang} />}
                heading={<Trans>Your Binance balances, on your phone</Trans>}
                tagline={
                    <Trans>
                        Paste a read-only API key and Budgie pulls your Binance balances and history straight to your phone, then merges
                        your P2P buys with the bank payment that funded them.
                    </Trans>
                }
            >
                <FeaturePageHero.Shot alt={firstShotAlt} locale={lang} scene="binance-sync-1" slug="binance-sync" />
            </FeaturePageHero>

            <FeatureStory>
                <FeatureStory.Intro heading={<Trans>Setup is one screen</Trans>}>
                    <Trans>
                        How to create the key, where to paste it, and the button that reads your balances back — connecting Binance fits on
                        a single screen.
                    </Trans>
                </FeatureStory.Intro>

                <FeatureStory.Step title={<Trans>The key is made on Binance</Trans>}>
                    <Trans>
                        The first row takes you to Binance&apos;s API management page, and the numbered list under it is the recipe: sign
                        in, then create a new System-generated API key. Budgie never creates the key for you, because it never sees your
                        Binance login.
                    </Trans>
                </FeatureStory.Step>
                <FeatureStory.Shot alt={firstShotAlt} locale={lang} scene="binance-sync-1" slug="binance-sync">
                    <FeatureStory.Callout index={0} y={0.22}>
                        <Trans>Opens Binance API management</Trans>
                    </FeatureStory.Callout>
                    <FeatureStory.Callout index={1} y={0.429}>
                        <Trans>Reading only, never trading</Trans>
                    </FeatureStory.Callout>
                    <FeatureStory.Callout index={2} y={0.893}>
                        <Trans>Reads your balances back</Trans>
                    </FeatureStory.Callout>
                </FeatureStory.Shot>

                <FeatureStory.Step title={<Trans>Only the reading permission</Trans>}>
                    <Trans>
                        Step three is the one that matters: keep only &quot;Enable Reading&quot; on, and never allow trading or withdrawals.
                        Permissions are enforced on Binance&apos;s side, and Budgie has no way to place an order or withdraw — it only
                        reads.
                    </Trans>
                </FeatureStory.Step>

                <FeatureStory.Step title={<Trans>Fetch Accounts, then choose</Trans>}>
                    <Trans>
                        The key and the secret go into the two fields below, masked as you type. Fetch Accounts asks Binance what you hold
                        and hands you the list: tick the assets you want as accounts, and Start Sync takes it from there.
                    </Trans>
                </FeatureStory.Step>
            </FeatureStory>

            <FeatureVersus
                heading={<Trans>Buying USDT without the mess</Trans>}
                lede={<Trans>A P2P purchase leaves two records. Here is what happens to them.</Trans>}
            >
                <FeatureVersus.Without title={<Trans>Tracking it by hand</Trans>}>
                    <FeatureVersus.Item>
                        <Trans>Bank payment counts as an expense</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Crypto arrival counts as income</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Statistics are off with every purchase</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>You match each pair yourself</Trans>
                    </FeatureVersus.Item>
                </FeatureVersus.Without>
                <FeatureVersus.With title={<Trans>Budgie with Binance</Trans>}>
                    <FeatureVersus.Item>
                        <Trans>Both legs merge into one transfer</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Nothing is counted as income</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Statistics stay clean</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Matched for you, doubtful ones left alone</Trans>
                    </FeatureVersus.Item>
                </FeatureVersus.With>
            </FeatureVersus>

            <FeatureProof
                crop={
                    <FeatureProof.Crop
                        alt={t(
                            i18n
                        )`Budgie Connect Binance screen with the numbered setup steps, including keeping only Enable Reading on, above the key and secret fields`}
                        locale={lang}
                        scene="binance-sync-1"
                        slug="binance-sync"
                        y={0.2}
                    />
                }
                heading={<Trans>Look at step three</Trans>}
                lede={<Trans>Step three tells you to leave trading and withdrawals off, and Budgie only reads balances and history.</Trans>}
            >
                <FeatureProof.Fact icon={Eye}>
                    <Trans>Setup asks for the reading permission only</Trans>
                </FeatureProof.Fact>
                <FeatureProof.Fact icon={Key}>
                    <Trans>Your key and secret never reach a Budgie server</Trans>
                </FeatureProof.Fact>
                <FeatureProof.Source />
            </FeatureProof>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={Wallet} title={<Trans>Balances straight from Binance</Trans>}>
                    <Trans>Balances taken from Binance itself, covering Spot, Funding, and Flexible and Locked Simple Earn</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Repeat} title={<Trans>Trades are not fake income</Trans>}>
                    <Trans>Spot trades and Convert land as transfers between two of your asset accounts, not as fake income</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={ArrowSwapHorizontal} title={<Trans>P2P buy and bank payment merged</Trans>}>
                    <Trans>A P2P purchase and the bank payment behind it merge into one cross-currency transfer</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Included>
                    <FeatureBenefits.Item>
                        <Trans>One account per wallet and asset, each with its own balance, history, and place in net worth</Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>Crypto and fiat deposits and withdrawals, P2P buy and sell orders, and Simple Earn rewards</Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>Staking, Earn and distribution rewards are tagged as passive income when they sync</Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>
                            The first sync walks up to five years of history backwards in windows; later runs only ask for the days since
                            the last one
                        </Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>Each source type is saved to your device as it finishes, and re-runs never create duplicates</Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>
                            Assets Budgie cannot price are listed under &quot;valuation unavailable&quot; at setup instead of vanishing
                        </Trans>
                    </FeatureBenefits.Item>
                </FeatureBenefits.Included>
            </FeatureBenefits>

            <FeatureDetails>
                <FeatureDetails.Item title={<Trans>A key that can only read</Trans>}>
                    <p>
                        <Trans>
                            Budgie asks for an API key and secret, and the setup screen tells you exactly how to create it: keep only
                            &quot;Enable Reading&quot; switched on, never trading, never withdrawals. Budgie only ever reads your balances
                            and history — there is no order or withdrawal feature in the app to use.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            Your key and secret stay in your own database. Nothing is proxied through a Budgie server, because there is no
                            Budgie server: the app talks to Binance directly, the same way it talks to your bank.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Item title={<Trans>P2P without double-counting</Trans>}>
                    <p>
                        <Trans>
                            Buying USDT with a bank card produces two records: money leaving your bank account and crypto arriving on
                            Binance. Counted separately, that is one phantom expense and one phantom income in your statistics every single
                            time.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            Budgie matches the two sides automatically. It prefers the fiat figures Binance itself quotes on the order (a
                            bank amount within about 2% of them), and otherwise compares the implied rate against the exchange rates on your
                            device, accepting up to a 10% difference — triangulating through your base currency, so a hryvnia payment for
                            USDT resolves without a direct currency pair. Both sides must sit within an hour of each other, and up to three
                            bank payments can add up to a single P2P purchase. When two candidates are equally plausible, nothing is merged:
                            an ambiguous guess is worse than a manual fix.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Item title={<Trans>Rewards as passive income</Trans>}>
                    <p>
                        <Trans>
                            Staking, Earn and distribution rewards that sync from Binance are tagged as passive income. You can see what
                            they earned over time in{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/passive-income-tracking`}>
                                passive income tracking
                            </Link>
                            .
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Guides locale={lang} slugs={FEATURE_METADATA.relatedArticleSlugs} />
            </FeatureDetails>

            <FeatureFaq locale={lang}>
                <FeatureFaq.Item
                    question={<Trans>Can Budgie trade or withdraw with my key?</Trans>}
                    answer={
                        <Trans>
                            No. Budgie only reads data from Binance, and the setup instructions ask you to create a key with reading
                            permission only. Permissions are set on Binance&apos;s side, so a key without trading or withdrawal rights
                            simply cannot be used for either.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Which balances are included?</Trans>}
                    answer={
                        <Trans>
                            Spot and Funding, as one account per wallet and asset. Flexible and Locked Simple Earn positions are added into
                            the Spot balance for the same asset, so a coin you have staked still shows its full quantity.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>How far back does the history go?</Trans>}
                    answer={
                        <Trans>
                            Five years for deposits, withdrawals, trades, Convert, and Earn rewards. P2P order history is limited to six
                            months, because that is as far back as Binance itself will serve.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>What if the app is closed mid-sync?</Trans>}
                    answer={
                        <Trans>
                            Each source type is committed to your local database as soon as it completes, so whatever finished is kept. The
                            next run asks Binance for those windows again, but rows already saved are recognised, so nothing is duplicated.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Do Binance holdings count towards net worth?</Trans>}
                    answer={
                        <Trans>
                            Yes — each asset is a normal account, so it rolls into net worth next to your bank accounts, deposits, and
                            debts.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Which Binance sources are not synced?</Trans>}
                    answer={
                        <Trans>
                            Auto-Invest, Binance Pay, Binance Card, gift cards, sub-account transfers, margin and futures are not synced
                            yet. Spot, Funding, Simple Earn (including locked rewards), P2P, Convert, dust to BNB conversions, deposits,
                            withdrawals, dividends, airdrops, Launchpool, ETH and SOL staking rewards and Spot to Funding transfers are.
                        </Trans>
                    }
                />
            </FeatureFaq>
        </FeaturePageShell>
    );
}
