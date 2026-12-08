/* eslint-disable max-lines-per-function */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { ArrowSwapHorizontal, Refresh, Scale } from 'reicon-react';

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

export default async function StockSplitAdjustmentFeaturePage(props: PageLangParam) {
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
                heading={<Trans>When a stock splits, your numbers stay right</Trans>}
                tagline={
                    <Trans>
                        Budgie adjusts your share count on its own, so your average cost and return stay correct. There is nothing to enter
                        and no broker to connect.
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

            <FeatureSpecTiles heading={<Trans>Example: 10 shares bought at $200, then a 2-for-1 split</Trans>}>
                <FeatureSpecTiles.Tile title={<Trans>shares you hold</Trans>} value={<Trans>10 → 20</Trans>}>
                    <Trans>The split doubles your shares. Budgie adds the extra 10 for you.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>average cost per share</Trans>} value={<Trans>$200 → $100</Trans>}>
                    <Trans>You still paid $2,000 in total. The same money is now spread over twice the shares.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>return at a price of $120</Trans>} value={<Trans>+$400 (+20%)</Trans>}>
                    <Trans>Without the adjustment the same position would show a false loss of $800, or 40%.</Trans>
                </FeatureSpecTiles.Tile>
            </FeatureSpecTiles>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={Refresh} title={<Trans>Applied on its own</Trans>}>
                    <Trans>Budgie adds one adjustment to your position. There is no prompt, no button and no form to fill in</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Scale} title={<Trans>What you paid does not change</Trans>}>
                    <Trans>The adjustment adds or removes shares, never money, so your cost and return are still on what you paid</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={ArrowSwapHorizontal} title={<Trans>Forward and reverse splits</Trans>}>
                    <Trans>A reverse split cuts your shares instead. A leftover under one share is cleared</Trans>
                </FeatureBenefits.Benefit>
            </FeatureBenefits>

            <FeatureDetails>
                <FeatureDetails.Item title={<Trans>When Budgie applies a split</Trans>}>
                    <p>
                        <Trans>
                            Budgie learns about a split from the price data it already loads for your holdings. It waits until that data
                            covers your trades, then applies the split once. It never writes a guess.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            It checks again after you add, edit or delete a buy or a sell, and after a sync brings in changes from another
                            device.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Item title={<Trans>If you already fixed it by hand</Trans>}>
                    <p>
                        <Trans>
                            If you changed the share count yourself, Budgie counts your correction and adds only what is still missing. It
                            never overwrites what you entered.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            When the numbers are unclear, Budgie adds less rather than guess, so a wrong adjustment cannot inflate your
                            position.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Item title={<Trans>The same result on every device</Trans>}>
                    <p>
                        <Trans>
                            Each split is applied once per account. With iCloud sync, every device ends up with the same share count, and a
                            device that is still waiting for price data simply waits.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            Your position, value and return come from the same place as before. See{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/stock-etf-tracking`}>
                                stock and ETF tracking
                            </Link>{' '}
                            and the{' '}
                            <Link className="font-semibold underline underline-offset-4" href={`/${lang}/features/holding-price-history`}>
                                price chart for each holding
                            </Link>
                            .
                        </Trans>
                    </p>
                </FeatureDetails.Item>
            </FeatureDetails>

            <FeatureFaq locale={lang}>
                <FeatureFaq.Item
                    question={<Trans>Do I have to enter a stock split myself?</Trans>}
                    answer={
                        <Trans>
                            No. Budgie adds the adjustment automatically once it has the price data it needs. You do not confirm anything.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Does a split change what I paid?</Trans>}
                    answer={
                        <Trans>
                            No. A split changes how many shares you hold, not how much you paid. Your total cost stays the same and your
                            average cost per share changes to match.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>What about reverse splits?</Trans>}
                    answer={
                        <Trans>
                            They work the other way. Budgie reduces your shares and raises your average cost per share. If a fraction of a
                            share is left over, it is cleared.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>What if I already corrected the share count myself?</Trans>}
                    answer={
                        <Trans>Budgie counts your correction and adds only the difference. It does not change an entry you made.</Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Why has my split not shown up yet?</Trans>}
                    answer={
                        <Trans>
                            Budgie waits until it has the prices it needs around your trades, and those load in the background. Once they
                            are in, the split is applied. Your trades are never sent anywhere to do this.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Does it need an account or a broker connection?</Trans>}
                    answer={
                        <Trans>
                            No. The adjustment is worked out on your phone from your own trades and the price data your holdings already
                            use.
                        </Trans>
                    }
                />
            </FeatureFaq>
        </FeaturePageShell>
    );
}
