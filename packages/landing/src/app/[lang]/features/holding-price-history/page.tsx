/* eslint-disable max-lines-per-function */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { ArrowSwapHorizontal, CalendarDays, ChartBarTrendUp } from 'reicon-react';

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
    )`Budgie market screen for Budgie Example Holdings with a $120 price, a one-year price chart that runs through a 2-for-1 split without a drop, the 1W, 1M, 3M and 1Y range control and a Your position card below`;

    return (
        <FeaturePageShell lang={lang} meta={FEATURE_METADATA}>
            <FeaturePageHero
                breadcrumbs={<FeatureBreadcrumbs current={featureName} locale={lang} />}
                heading={<Trans>Daily price charts for stocks, ETFs and crypto</Trans>}
                tagline={<Trans>Follow each holding&apos;s price day by day, right next to your own return.</Trans>}
            >
                <FeaturePageHero.Shot alt={heroShotAlt} locale={lang} scene="holding-price-history-1" slug="holding-price-history" />
            </FeaturePageHero>

            <FeatureSpecTiles heading={<Trans>Price history at a glance</Trans>}>
                <FeatureSpecTiles.Tile title={<Trans>of daily prices: 1W · 1M · 3M · 1Y</Trans>} value={<Trans>1 year</Trans>}>
                    <Trans>Tap a range and the change over it appears under the price.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>stored on your phone</Trans>} value={<Trans>Offline</Trans>}>
                    <Trans>Once loaded, charts open without a connection.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>no drop on the split day</Trans>} value={<Trans>Split-safe</Trans>}>
                    <Trans>A 2-for-1 split does not halve the line.</Trans>
                </FeatureSpecTiles.Tile>
            </FeatureSpecTiles>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={CalendarDays} title={<Trans>Read the price on any day</Trans>}>
                    <Trans>Slide your finger along the chart and it shows that day&apos;s date and price</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={ChartBarTrendUp} title={<Trans>Your return, whatever the range</Trans>}>
                    <Trans>Changing the range moves the chart, not your return, so you always see what you have made or lost</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={ArrowSwapHorizontal} title={<Trans>Its price in its currency, totals in yours</Trans>}>
                    <Trans>
                        A German stock keeps its euro price, while your position&apos;s value and return follow your base currency, such as
                        US dollars
                    </Trans>
                </FeatureBenefits.Benefit>
            </FeatureBenefits>

            <FeatureDetails>
                <FeatureDetails.Item title={<Trans>Price change vs your return</Trans>}>
                    <p>
                        <Trans>
                            The change under the price is how far the price moved over the range you picked, from its first day to today.
                            The return on the position card below compares what your holding is worth now with what you paid for it.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Item title={<Trans>The change up to that day</Trans>}>
                    <p>
                        <Trans>
                            While you hold a day on the chart, the change under the price runs from the first day of the range to that day,
                            not to today, with both dates beside it.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Item title={<Trans>Weekends and old prices</Trans>}>
                    <p>
                        <Trans>
                            Stock markets close at weekends and on holidays, so the latest price can be a few days old. When it is more than
                            a day old, a clock next to the price shows its age and date, the chart ends on that date instead of today, and
                            your position is valued at the last known price.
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
                    question={<Trans>How far back does price history go?</Trans>}
                    answer={
                        <Trans>
                            The longest range on the chart is one year, and Budgie keeps a year of daily prices for each holding. For stocks
                            and ETFs it also loads prices back to your earliest trade, so older splits are still counted.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>What currency is the price shown in?</Trans>}
                    answer={
                        <Trans>
                            A stock or ETF shows its price in the currency it trades in, such as US dollars for a US stock. The position
                            card below converts your holding into your base currency, so its value and return match the rest of your
                            accounts.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Why does my holding say no price history yet?</Trans>}
                    answer={
                        <Trans>
                            A new holding loads its history in the background, and the chart shows how many days have loaded. It says there
                            is no price history yet when the download failed, for example because you were offline, or when the market data
                            provider has no prices for that ticker.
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
