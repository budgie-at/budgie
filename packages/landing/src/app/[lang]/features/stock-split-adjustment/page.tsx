/* eslint-disable max-lines-per-function */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { ArrowSwapHorizontal, CalendarTick, Wallet } from 'reicon-react';

import { FeatureBenefits } from '../../../../feature/component/feature-benefits/feature-benefits';
import { FeatureBreadcrumbs } from '../../../../feature/component/feature-breadcrumbs/feature-breadcrumbs';
import { FeatureDetails } from '../../../../feature/component/feature-details/feature-details';
import { FeatureFaq } from '../../../../feature/component/feature-faq/feature-faq';
import { FeaturePageHero } from '../../../../feature/component/feature-page-hero/feature-page-hero';
import { FeaturePageShell } from '../../../../feature/component/feature-page-shell/feature-page-shell';
import { FeatureVersus } from '../../../../feature/component/feature-versus/feature-versus';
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
    )`Budgie account screen for Budgie Example Holdings with a balance of 20 BGTX, a Balance Adjustment entry adding 10 BGTX on the split day and the original buy of 10 BGTX below it`;

    return (
        <FeaturePageShell lang={lang} meta={FEATURE_METADATA}>
            <FeaturePageHero
                breadcrumbs={<FeatureBreadcrumbs current={featureName} locale={lang} />}
                heading={<Trans>When a stock splits, your numbers stay right</Trans>}
                tagline={
                    <Trans>
                        Budgie adjusts your share count on its own, so your average cost and return stay correct, with no broker to connect.
                    </Trans>
                }
            >
                <FeaturePageHero.Shot alt={heroShotAlt} locale={lang} scene="stock-split-adjustment-1" slug="stock-split-adjustment" />
            </FeaturePageHero>

            <FeatureVersus
                heading={<Trans>10 shares bought at $200, a 2-for-1 split, price now $120</Trans>}
                lede={
                    <strong className="font-semibold text-foreground">
                        <Trans>Without the adjustment, a 20% gain shows up as a 40% loss.</Trans>
                    </strong>
                }
            >
                <FeatureVersus.Without title={<Trans>Without the adjustment</Trans>}>
                    <FeatureVersus.Item>
                        <Trans>Return −$800 (−40%)</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>10 shares</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Average cost $200</Trans>
                    </FeatureVersus.Item>
                </FeatureVersus.Without>
                <FeatureVersus.With title={<Trans>With Budgie</Trans>}>
                    <FeatureVersus.Item>
                        <Trans>Return +$400 (+20%)</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>20 shares</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Average cost $100</Trans>
                    </FeatureVersus.Item>
                </FeatureVersus.With>
            </FeatureVersus>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={CalendarTick} title={<Trans>One entry on the split day</Trans>}>
                    <Trans>The extra shares arrive as a single Balance Adjustment in the account, dated the day of the split</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Wallet} title={<Trans>What you paid does not change</Trans>}>
                    <Trans>The adjustment adds or removes shares, never money, so your cost and return are still on what you paid</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={ArrowSwapHorizontal} title={<Trans>Reverse splits too</Trans>}>
                    <Trans>In a 1-for-10 reverse split, 10 shares become 1 and your cost per share rises to match</Trans>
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
                            never changes an adjustment you added yourself.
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
                    question={<Trans>Why has my split not shown up yet?</Trans>}
                    answer={
                        <Trans>
                            Budgie waits until it has the prices it needs around your trades, and those load in the background. Once they
                            are in, the split is applied. Your trades are never sent anywhere to do this.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Will the split look like a crash on the price chart?</Trans>}
                    answer={
                        <Trans>
                            No. Budgie reloads the earlier prices so they match the new share count, and the chart shows no drop on the
                            split day.
                        </Trans>
                    }
                />
            </FeatureFaq>
        </FeaturePageShell>
    );
}
