/* eslint-disable max-lines-per-function */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { ArrowSwapHorizontal, CalendarDays, WifiOff } from 'reicon-react';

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
    )`Budgie market screen for Budgie Example Holdings: a price of $120, up $34 or 39.53% over the past year, a one-year price chart, the 1W, 1M, 3M and 1Y range control and a Your position card with a return of $400, or 20%`;

    return (
        <FeaturePageShell lang={lang} meta={FEATURE_METADATA}>
            <FeaturePageHero
                breadcrumbs={<FeatureBreadcrumbs current={featureName} locale={lang} />}
                heading={<Trans>Daily prices for stocks, ETFs and crypto</Trans>}
                tagline={<Trans>Follow each holding&apos;s price day by day, even offline.</Trans>}
            >
                <FeaturePageHero.Shot
                    alt={heroShotAlt}
                    cropEnd={0.511}
                    desktopCropEnd={0.772}
                    locale={lang}
                    scene="holding-price-history-1"
                    slug="holding-price-history"
                />
            </FeaturePageHero>

            <FeatureSpecTiles heading={<Trans>Price history at a glance</Trans>}>
                <FeatureSpecTiles.Tile title={<Trans>of daily prices</Trans>} value={<Trans>1 year</Trans>}>
                    <Trans>1W, 1M, 3M and 1Y each show the price change for that period.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile
                    title={<Trans>no amounts or trades sent</Trans>}
                    value={<Trans context="price-history-tile">Private</Trans>}
                >
                    <Trans>Price requests carry only a ticker and a date range.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>no drop on the split day</Trans>} value={<Trans>Adjusted</Trans>}>
                    <Trans>Past prices are reloaded already adjusted for the split.</Trans>
                </FeatureSpecTiles.Tile>
            </FeatureSpecTiles>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={CalendarDays} title={<Trans>Read the price on any day</Trans>}>
                    <Trans>Slide your finger along the chart and it shows that day&apos;s date and price</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={WifiOff} title={<Trans>Charts open offline</Trans>}>
                    <Trans>Once loaded, each chart is stored on your phone and opens without a connection</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={ArrowSwapHorizontal} title={<Trans>Listed price, your currency</Trans>}>
                    <Trans>A German stock keeps its euro price, while its value and return show in your base currency</Trans>
                </FeatureBenefits.Benefit>
            </FeatureBenefits>

            <FeatureDetails>
                <FeatureDetails.Item title={<Trans>Price change vs your return</Trans>}>
                    <p>
                        <Trans>
                            The change under the price is how far the price moved over the range you picked, from its first day to today.
                            The return on the position card compares what your holding is worth now with what you paid for it.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Item title={<Trans>Change up to a selected day</Trans>}>
                    <p>
                        <Trans>
                            While you hold a day on the chart, the change under the price runs from the first day of the range to that day,
                            not to today, with both dates beside it.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Item title={<Trans>Weekends and stale prices</Trans>}>
                    <p>
                        <Trans>
                            Stock markets close at weekends and on holidays, so the latest price can be a few days old. When it is more than
                            a day old, a clock next to the price shows its age and date, the chart ends on that date instead of today, and
                            your position is valued at the last known price.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Guides locale={lang} slugs={FEATURE_METADATA.relatedArticleSlugs} />
            </FeatureDetails>

            <FeatureFaq locale={lang}>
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
                    question={<Trans>Where do the prices come from?</Trans>}
                    answer={
                        <Trans>
                            Budgie looks up listings and daily prices from a market data provider and stores them on your phone. Your
                            amounts and trades are never uploaded: the provider only gets the search text you type and price requests for
                            the tickers you hold.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Why does my holding show no price history yet?</Trans>}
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
