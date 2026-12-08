/* eslint-disable max-lines-per-function */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { Bell, ChartLine, Wallet } from 'reicon-react';

import { FeatureBenefits } from '../../../../feature/component/feature-benefits/feature-benefits';
import { FeatureBreadcrumbs } from '../../../../feature/component/feature-breadcrumbs/feature-breadcrumbs';
import { FeatureDetails } from '../../../../feature/component/feature-details/feature-details';
import { FeatureFaq } from '../../../../feature/component/feature-faq/feature-faq';
import { FeaturePageHero } from '../../../../feature/component/feature-page-hero/feature-page-hero';
import { FeaturePageShell } from '../../../../feature/component/feature-page-shell/feature-page-shell';
import { FeatureSpecTiles } from '../../../../feature/component/feature-spec-tiles/feature-spec-tiles';
import { createFeatureGenerateMetadata } from '../../../../feature/utils/create-feature-generate-metadata.util';
import { PageLangParam, initLingui } from '../../../../i18n/init-lingui';

import { FEATURE_METADATA } from './metadata';

export const generateMetadata = createFeatureGenerateMetadata(FEATURE_METADATA);

export default async function HoldingPriceHistoryFeaturePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    const featureName = i18n._(FEATURE_METADATA.name);
    const heroShotAlt = t(
        i18n
    )`Budgie market screen for Budgie Example Holdings with a $120 price, a three-month price chart that runs through a 2-for-1 split without a drop, the 1W, 1M, 3M and 1Y range control and a Your position card below`;

    return (
        <FeaturePageShell lang={lang} meta={FEATURE_METADATA}>
            <FeaturePageHero
                breadcrumbs={<FeatureBreadcrumbs current={featureName} locale={lang} />}
                heading={<Trans>Daily price charts for stocks and coins</Trans>}
                tagline={
                    <Trans>See how each holding has moved, from the past week to the past year, and how that changes your return.</Trans>
                }
            >
                <FeaturePageHero.Shot alt={heroShotAlt} locale={lang} scene="holding-price-history-1" slug="holding-price-history" />
            </FeaturePageHero>

            <FeatureSpecTiles heading={<Trans>A holding&apos;s price at a glance</Trans>}>
                <FeatureSpecTiles.Tile title={<Trans>1W · 1M · 3M · 1Y</Trans>} value={<Trans>4 ranges</Trans>}>
                    <Trans>One price per day, up to the past year.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>no connection needed</Trans>} value={<Trans>Offline</Trans>}>
                    <Trans>The chart reads the daily prices already stored on your phone.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>on a split day</Trans>} value={<Trans>No drop</Trans>}>
                    <Trans>When a stock splits, Budgie reloads the earlier prices to match.</Trans>
                </FeatureSpecTiles.Tile>
            </FeatureSpecTiles>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={ChartLine} title={<Trans>Read the price on any day</Trans>}>
                    <Trans>Slide your finger along the chart and it shows that day&apos;s date and price</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Wallet} title={<Trans>Your return under the chart</Trans>}>
                    <Trans>Below the chart you see your balance, its value, what you paid and your return</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Bell} title={<Trans>Out-of-date prices flagged</Trans>}>
                    <Trans>
                        If the latest price is more than a day old, Budgie says so and values your position at the last known price
                    </Trans>
                </FeatureBenefits.Benefit>
            </FeatureBenefits>

            <FeatureDetails>
                <FeatureDetails.Item title={<Trans>What the chart shows</Trans>}>
                    <p>
                        <Trans>
                            One price per day for the range you pick. The change over that range sits under the price, and the axis runs
                            from the first day shown to today.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Item title={<Trans>Where to find the chart</Trans>}>
                    <p>
                        <Trans>
                            On Home, tap an asset under Investments or Crypto to open its market page. See{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/stock-etf-tracking`}>
                                stock and ETF tracking
                            </Link>{' '}
                            or{' '}
                            <Link
                                className="font-semibold underline underline-offset-4"
                                href={`/${lang}/features/crypto-investment-tracking`}
                            >
                                crypto tracking
                            </Link>{' '}
                            for how to add a holding.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
            </FeatureDetails>

            <FeatureFaq locale={lang}>
                <FeatureFaq.Item
                    question={<Trans>Where do the prices come from?</Trans>}
                    answer={
                        <Trans>
                            Budgie looks up listings and daily prices from a market data provider and stores them on your phone. Your
                            holdings and trades are never uploaded: the provider only gets the search text you type and price requests for
                            the tickers you hold.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Why does my holding say no price history yet?</Trans>}
                    answer={
                        <Trans>
                            A new holding loads its history in the background, and the chart shows how many days have loaded. If no prices
                            are available for it, Budgie says there is no price history yet.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Can I see my whole portfolio on one chart?</Trans>}
                    answer={
                        <Trans>
                            The chart shows the price of one asset. Your totals for Investments and Crypto, each with its return, are on
                            Home.
                        </Trans>
                    }
                />
            </FeatureFaq>
        </FeaturePageShell>
    );
}
