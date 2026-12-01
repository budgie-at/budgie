/* eslint-disable max-lines-per-function */
import { Trans } from '@lingui/react/macro';
import { Bank, ChartLine, Coins, Layer } from 'reicon-react';

import { FeatureBenefits } from '../../../../feature/component/feature-benefits/feature-benefits';
import { FeatureBreadcrumbs } from '../../../../feature/component/feature-breadcrumbs/feature-breadcrumbs';
import { FeatureDetails } from '../../../../feature/component/feature-details/feature-details';
import { FeatureFaq } from '../../../../feature/component/feature-faq/feature-faq';
import { FeaturePageHero } from '../../../../feature/component/feature-page-hero/feature-page-hero';
import { FeaturePageShell } from '../../../../feature/component/feature-page-shell/feature-page-shell';
import { FeatureSpecTiles } from '../../../../feature/component/feature-spec-tiles/feature-spec-tiles';
import { FeatureVersus } from '../../../../feature/component/feature-versus/feature-versus';
import { createFeatureGenerateMetadata } from '../../../../feature/utils/create-feature-generate-metadata.util';
import { PageLangParam, initLingui } from '../../../../i18n/init-lingui';

import { FEATURE_METADATA } from './metadata';

export const generateMetadata = createFeatureGenerateMetadata(FEATURE_METADATA);

export default async function PassiveIncomeTrackingFeaturePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    const featureName = i18n._(FEATURE_METADATA.name);

    return (
        <FeaturePageShell lang={lang} meta={FEATURE_METADATA}>
            <FeaturePageHero
                breadcrumbs={<FeatureBreadcrumbs current={featureName} locale={lang} />}
                heading={<Trans>Staking, dividends and interest, tracked for you</Trans>}
                tagline={
                    <Trans>
                        Budgie tags the money your holdings earn as passive income when you sync. A Passive income screen shows what each
                        holding paid, over a month, three months, a year or all time, and crypto yield and deposit interest stay out of your
                        budget income.
                    </Trans>
                }
            />

            <FeatureSpecTiles heading={<Trans>No setup, no approval steps</Trans>}>
                <FeatureSpecTiles.Tile title={<Trans>sources tagged on their own</Trans>} value={<Trans>3</Trans>}>
                    <Trans>Binance rewards, Inzhur dividends and bank interest are tagged as they sync or import.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>ranges for the chart</Trans>} value={<Trans>1M, 3M, 1Y, All</Trans>}>
                    <Trans>Switch the range to see what you earned over a month, three months, a year or since you started.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile
                    title={<Trans>kept out of budget income</Trans>}
                    value={<Trans>Crypto yield, deposit interest</Trans>}
                >
                    <Trans>Crypto yield and interest credited to deposit accounts stay out of your budget income.</Trans>
                </FeatureSpecTiles.Tile>
            </FeatureSpecTiles>

            <FeatureVersus
                heading={<Trans>Two ways to follow what your money earns</Trans>}
                lede={<Trans>Rewards arrive in many places and are easy to miss.</Trans>}
            >
                <FeatureVersus.Without title={<Trans>Check each app by hand</Trans>}>
                    <FeatureVersus.Item>
                        <Trans>Staking, dividends and interest live in separate apps</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Rewards pile into your monthly income and skew the budget</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Interest on a deposit is hard to tie back to the deposit</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>No total for what everything earned</Trans>
                    </FeatureVersus.Item>
                </FeatureVersus.Without>
                <FeatureVersus.With title={<Trans>Let Budgie tag it</Trans>}>
                    <FeatureVersus.Item>
                        <Trans>One screen shows every payout, grouped by kind</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>
                            Crypto yield and deposit interest stay out of budget income, and passive income stays out of recurring income
                            detection
                        </Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Bank interest is attributed to the matching deposit</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Each holding shows what it earned and its annual yield</Trans>
                    </FeatureVersus.Item>
                </FeatureVersus.With>
            </FeatureVersus>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={Coins} title={<Trans>Tagged when you sync</Trans>}>
                    <Trans>
                        Binance staking, Earn and distribution rewards, Inzhur dividends and dividend tax, and bank interest get a passive
                        income kind with no steps from you
                    </Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={ChartLine} title={<Trans>A chart you can scrub</Trans>}>
                    <Trans>
                        See earnings per period or as a running total, with a legend by kind: Staking &amp; Earn, Interest, Dividends,
                        Distributions and Tax withheld
                    </Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Bank} title={<Trans>Interest lands on the right account</Trans>}>
                    <Trans>
                        Interest on a current account belongs to that account, unless the bank held a deposit or savings account in the same
                        currency when it paid out
                    </Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Layer} title={<Trans>Holdings open as their own screens</Trans>}>
                    <Trans>
                        Open a holding to see its payouts by date. A foreign-currency holding shows in its own currency, and payouts Budgie
                        could not match collapse into one group
                    </Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Included>
                    <FeatureBenefits.Item>
                        <Trans>Dividends and dividend tax from Inzhur are tagged with their fund</Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>Balance growth on a deposit with a rate is recorded as interest</Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>Add an expected yield to a deposit or savings account</Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>Close a deposit with the amount you received and Budgie prefills the expected interest</Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>Change a transaction&apos;s passive income kind from its details if you disagree</Trans>
                    </FeatureBenefits.Item>
                </FeatureBenefits.Included>
            </FeatureBenefits>

            <FeatureDetails>
                <FeatureDetails.Item title={<Trans>Where it shows up</Trans>}>
                    <p>
                        <Trans>
                            Passive income is its own screen, and the Categories tab in Analytics shows a Passive income card. The top of
                            the screen shows what you earned in the chosen range and how it compares with the same stretch just before.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            Below the chart, your holdings list what each one earned, its annual yield and how many payouts it made. When it
                            can, Budgie also shows what you would earn over a year at your current pace.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            Until you have any, the screen invites you to connect an exchange or add a deposit. It fills in as payouts
                            arrive.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Item title={<Trans>How the figures are worked out</Trans>}>
                    <p>
                        <Trans>
                            Earned is before tax. Crypto rewards are valued at the day&apos;s opening price, using the most recent price
                            within 3 days. Fund prices can be up to 31 days old. Figures that rest on an estimated price are marked with ≈,
                            and an info sheet says which prices were estimated.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            Annual yield uses the last 365 days. Crypto yield is measured on your whole balance, staked or not.
                            Distributions count as income but not in the yield.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            Figures are calculated on your phone, and Budgie runs no server. Connected banks and exchanges are synced
                            directly, prices are fetched to value rewards and funds, and optional iCloud sync keeps a copy in your own
                            iCloud.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Guides locale={lang} slugs={FEATURE_METADATA.relatedArticleSlugs} />
            </FeatureDetails>

            <FeatureFaq locale={lang}>
                <FeatureFaq.Item
                    question={<Trans>Which income does Budgie tag automatically?</Trans>}
                    answer={
                        <Trans>
                            Binance staking, Earn and distribution rewards, Inzhur dividends and dividend tax, and interest paid by your
                            bank. You do not approve anything. Tags are applied as your accounts sync or import.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Are stock and ETF dividends tagged automatically?</Trans>}
                    answer={
                        <Trans>
                            No. Brokerage accounts are entered by hand, so Budgie does not tag their dividends for you. You can set the
                            passive income kind on a transaction from its details.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Does passive income count as budget income?</Trans>}
                    answer={
                        <Trans>
                            Crypto yield and interest credited to deposit accounts are left out of budget income. Dividends and interest
                            paid into a current account do count as budget income. Passive income is left out of recurring income detection.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Where does interest on my current account go?</Trans>}
                    answer={
                        <Trans>
                            It belongs to that account. The exception is when your bank also held a deposit or savings account in the same
                            currency on the payout date. Then the interest is attributed to it.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>What happens when I close a deposit?</Trans>}
                    answer={
                        <Trans>
                            Enter the amount you received. Budgie shows the interest it will record and prefills it from the deposit&apos;s
                            history. The closed deposit is hidden, not deleted, so its interest still counts in your passive income.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Does my data leave my phone?</Trans>}
                    answer={
                        <Trans>
                            Passive income is calculated on your phone, and Budgie runs no server. Connected banks and exchanges are synced
                            directly, prices are fetched to value rewards and funds, and optional iCloud sync keeps a copy in your own
                            iCloud.
                        </Trans>
                    }
                />
            </FeatureFaq>
        </FeaturePageShell>
    );
}
