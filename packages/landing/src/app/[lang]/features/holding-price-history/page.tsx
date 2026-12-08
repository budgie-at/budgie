/* eslint-disable max-lines-per-function */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { ChartLine, Coins, History } from 'reicon-react';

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
    )`Budgie market screen for Budgie Example Holdings with a $120 price, a one-year price chart, the 1W, 1M, 3M and 1Y range control and a Your position card below`;

    return (
        <FeaturePageShell lang={lang} meta={FEATURE_METADATA}>
            <FeaturePageHero
                breadcrumbs={<FeatureBreadcrumbs current={featureName} locale={lang} />}
                heading={<Trans>A price chart for every stock, ETF and coin you hold</Trans>}
                tagline={
                    <Trans>
                        Open a holding to see its price over a week, a month, three months or a year. Your position, cost and return sit
                        below the chart.
                    </Trans>
                }
            >
                <FeaturePageHero.Shot alt={heroShotAlt} locale={lang} scene="holding-price-history-1" slug="holding-price-history" />
            </FeaturePageHero>

            <FeatureSpecTiles heading={<Trans>A holding&apos;s price at a glance</Trans>}>
                <FeatureSpecTiles.Tile title={<Trans>BGTX over the past year</Trans>} value={<Trans>+22.24%</Trans>}>
                    <Trans>The change for the range you pick sits under the price.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>of daily prices</Trans>} value={<Trans>1 year</Trans>}>
                    <Trans>One price per day, up to the past year.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>prices kept on your phone</Trans>} value={<Trans>Offline</Trans>}>
                    <Trans>The chart opens from the daily prices stored on your phone. New prices arrive when you are back online.</Trans>
                </FeatureSpecTiles.Tile>
            </FeatureSpecTiles>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={ChartLine} title={<Trans>Read the price on any day</Trans>}>
                    <Trans>Slide your finger along the chart and it shows that day&apos;s date and price</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={History} title={<Trans>A split is not a crash</Trans>}>
                    <Trans>When a stock splits, Budgie reloads the earlier prices so the chart does not show the split as a drop</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Coins} title={<Trans>Stocks, ETFs and crypto alike</Trans>}>
                    <Trans>Every holding gets the same chart, whether it is a share, a fund or a coin</Trans>
                </FeatureBenefits.Benefit>
            </FeatureBenefits>

            <FeatureDetails>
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
                <FeatureDetails.Item title={<Trans>When a price is out of date</Trans>}>
                    <p>
                        <Trans>
                            If the latest price is more than a day old, Budgie says so and values your position at the last known price.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Item title={<Trans>Your shares after a split</Trans>}>
                    <p>
                        <Trans>
                            Budgie also adjusts the share count itself, so your value and return stay right. See{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/stock-split-adjustment`}>
                                automatic stock splits
                            </Link>
                            .
                        </Trans>
                    </p>
                </FeatureDetails.Item>
            </FeatureDetails>

            <FeatureFaq locale={lang}>
                <FeatureFaq.Item
                    question={<Trans>Can I see my whole portfolio on one chart?</Trans>}
                    answer={
                        <Trans>
                            The chart shows the price of one asset. Your totals for Investments and Crypto, each with its return, are on
                            Home.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Where do the prices come from?</Trans>}
                    answer={
                        <Trans>
                            Budgie looks up listings and daily prices from a market data provider. It stores the prices on your phone and
                            uses them to value your positions.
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
            </FeatureFaq>
        </FeaturePageShell>
    );
}
