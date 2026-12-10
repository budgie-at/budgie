/* eslint-disable max-lines-per-function */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { ArrowSwapHorizontal, ChartLine, Wallet } from 'reicon-react';

import { FeatureBenefits } from '../../../../feature/component/feature-benefits/feature-benefits';
import { FeatureBreadcrumbs } from '../../../../feature/component/feature-breadcrumbs/feature-breadcrumbs';
import { FeatureDetails } from '../../../../feature/component/feature-details/feature-details';
import { FeatureFaq } from '../../../../feature/component/feature-faq/feature-faq';
import { FeaturePageHero } from '../../../../feature/component/feature-page-hero/feature-page-hero';
import { FeaturePageShell } from '../../../../feature/component/feature-page-shell/feature-page-shell';
import { FeatureSpecTiles } from '../../../../feature/component/feature-spec-tiles/feature-spec-tiles';
import { FeatureHeroFocusEnum } from '../../../../feature/enum/feature-hero-focus.enum';
import { createFeatureGenerateMetadata } from '../../../../feature/utils/create-feature-generate-metadata.util';
import { PageLangParam, initLingui } from '../../../../i18n/init-lingui';

import { FEATURE_METADATA } from './metadata';

export const generateMetadata = createFeatureGenerateMetadata(FEATURE_METADATA);

export default async function StockEtfTrackingFeaturePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    const featureName = i18n._(FEATURE_METADATA.name);
    const heroShotAlt = t(
        i18n
    )`Budgie Home screen with cash, savings and bank accounts and an Investments section showing 25 shares of Budgie Example Holdings worth $3,000 with a 25% return`;

    return (
        <FeaturePageShell lang={lang} meta={FEATURE_METADATA}>
            <FeaturePageHero
                breadcrumbs={<FeatureBreadcrumbs current={featureName} locale={lang} />}
                heading={<Trans>Your stocks and ETFs, next to your cash</Trans>}
                tagline={
                    <Trans>
                        Budgie values each position, shows your return and counts it in your net worth. You record your own buys and sells,
                        with no broker connection.
                    </Trans>
                }
            >
                <FeaturePageHero.Shot
                    alt={heroShotAlt}
                    focus={FeatureHeroFocusEnum.BOTTOM}
                    locale={lang}
                    scene="stock-etf-tracking-1"
                    slug="stock-etf-tracking"
                />
            </FeaturePageHero>

            <FeatureSpecTiles heading={<Trans>Your portfolio at a glance</Trans>}>
                <FeatureSpecTiles.Tile title={<Trans>for every value and return</Trans>} value={<Trans>One currency</Trans>}>
                    <Trans>A stock priced in euros is shown with its price and its value in your base currency.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>per stock across brokers</Trans>} value={<Trans>One row</Trans>}>
                    <Trans>Home merges the same stock from every broker that holds it.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>your trades and balances</Trans>} value={<Trans>Not sent</Trans>}>
                    <Trans>Budgie never receives your trades. The market data provider gets only search text and price requests.</Trans>
                </FeatureSpecTiles.Tile>
            </FeatureSpecTiles>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={Wallet} title={<Trans>A brokerage with its own cash</Trans>}>
                    <Trans>Choose Brokerage when you add an account. It holds a cash account that funds your buys</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={ArrowSwapHorizontal} title={<Trans>Buys and sells with fees</Trans>}>
                    <Trans>A buy moves cash into shares. A sell moves shares back to cash. Either one can carry a fee</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={ChartLine} title={<Trans>Return on what you paid</Trans>}>
                    <Trans>Each position shows its return, and the sales you made show a realized return</Trans>
                </FeatureBenefits.Benefit>
            </FeatureBenefits>

            <FeatureDetails>
                <FeatureDetails.Item title={<Trans>From a brokerage to a position</Trans>}>
                    <p>
                        <Trans>
                            Open Add account, choose Brokerage and give it a name. Open the brokerage, choose Add position and search for
                            what you bought.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            Enter the shares, the price and an optional fee. To sell, open the position and choose Sell from its actions
                            menu.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Item title={<Trans>How the return is worked out</Trans>}>
                    <p>
                        <Trans>
                            Budgie matches each sale to your oldest shares first, so the cost of what you sold is the cost of the shares you
                            bought earliest. Fees on a buy are added to what you paid. What you sold gives the realized return, and what you
                            still hold gives the return on what you paid.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            Values and returns are converted to your base currency. If a stock is priced in another currency, its market
                            page shows the price in that currency with the converted amount beside it.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Item title={<Trans>How Home groups your holdings</Trans>}>
                    <p>
                        <Trans>
                            On Home, Investments shows one row per asset, merged across every broker that holds it. The section header shows
                            the total return. Tap an asset to open its market page, with the price and your position.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            The market page lists where you hold the asset under Held in. Tap a row there to open that position, where Sell
                            and the trade history live.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Guides locale={lang} slugs={FEATURE_METADATA.relatedArticleSlugs} />
            </FeatureDetails>

            <FeatureFaq locale={lang}>
                <FeatureFaq.Item
                    question={<Trans>Does Budgie connect to my broker?</Trans>}
                    answer={
                        <Trans>
                            No. A brokerage in Budgie is a manual account. You record your own buys and sells, and Budgie does not log in to
                            your broker or read its data.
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
                    question={<Trans>Is my portfolio uploaded anywhere?</Trans>}
                    answer={
                        <Trans>
                            Budgie never receives your trades. The market data provider gets the search text you type and price requests for
                            the tickers you hold. Your positions, trades and balances are not sent to it. If you turn on iCloud sync, a copy
                            is kept in your own iCloud.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Can I track stocks in a different currency?</Trans>}
                    answer={
                        <Trans>
                            Yes. A stock keeps the currency it trades in, and Budgie converts its value and return to your base currency.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Are my stocks part of my net worth?</Trans>}
                    answer={<Trans>Yes. Positions you add are included in your net worth, next to your bank accounts.</Trans>}
                />
                <FeatureFaq.Item
                    question={<Trans>Can I record fees?</Trans>}
                    answer={
                        <Trans>
                            Yes. Add a fee to a buy or a sell. A buy fee counts toward what you paid, and a sell fee is taken from what you
                            receive.
                        </Trans>
                    }
                />
            </FeatureFaq>
        </FeaturePageShell>
    );
}
