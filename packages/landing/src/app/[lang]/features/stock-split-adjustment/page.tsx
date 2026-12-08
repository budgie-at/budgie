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
    )`Budgie market screen for Budgie Example Holdings scrolled to Your position: a balance of 20 BGTX worth $2,400, a cost basis of $2,000 at an average of $100 per BGTX and a return of $400, or 20%`;

    return (
        <FeaturePageShell lang={lang} meta={FEATURE_METADATA}>
            <FeaturePageHero
                breadcrumbs={<FeatureBreadcrumbs current={featureName} locale={lang} />}
                heading={<Trans>Stock or ETF split? Your numbers stay correct</Trans>}
                tagline={
                    <Trans>
                        Budgie records the change in shares as one Balance Adjustment on the split day, so your average cost and return come
                        out right.
                    </Trans>
                }
            >
                <FeaturePageHero.Shot
                    alt={heroShotAlt}
                    focus={FeatureHeroFocusEnum.BOTTOM}
                    locale={lang}
                    scene="stock-split-adjustment-1"
                    slug="stock-split-adjustment"
                />
            </FeaturePageHero>

            <FeatureVersus
                heading={<Trans>A 20% gain, not a 40% loss</Trans>}
                lede={<Trans>10 shares bought at $200, $2,000 in total. Then a 2-for-1 split, and the price is now $120.</Trans>}
            >
                <FeatureVersus.Without title={<Trans>If the split is missed: −&#x2060;$800&nbsp;(−40%)</Trans>}>
                    <FeatureVersus.Item>
                        <Trans>10 shares</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Average cost $200</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Position value $1,200</Trans>
                    </FeatureVersus.Item>
                </FeatureVersus.Without>
                <FeatureVersus.With title={<Trans>With Budgie: +&#x2060;$400&nbsp;(+20%)</Trans>}>
                    <FeatureVersus.Item>
                        <Trans>20 shares</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Average cost $100</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Position value $2,400</Trans>
                    </FeatureVersus.Item>
                </FeatureVersus.With>
            </FeatureVersus>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={CalendarTick} title={<Trans>One entry on the split day</Trans>}>
                    <Trans>The change in shares arrives as a single Balance Adjustment in the account, dated the day of the split</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Wallet} title={<Trans>What you paid does not change</Trans>}>
                    <Trans>The adjustment adds or removes shares, never money, so your cost and return still match what you paid</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={ArrowSwapHorizontal} title={<Trans>Reverse splits too</Trans>}>
                    <Trans>In a 1-for-10 reverse split, 10 shares become 1 and your cost per share rises to match</Trans>
                </FeatureBenefits.Benefit>
            </FeatureBenefits>

            <FeatureDetails>
                <FeatureDetails.Item title={<Trans>When Budgie applies a split</Trans>}>
                    <p>
                        <Trans>
                            In the background, Budgie loads the daily prices for your holding back to your earliest trade. Once they are in,
                            it applies each split once, as a single Balance Adjustment. Until then, your share count stays as you entered
                            it.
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
                            If it cannot tell whether a trade came before or after the split, Budgie counts it the way that adds fewer
                            shares, so an adjustment never gives you shares you do not have.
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
                    question={<Trans>Why has my split not shown up yet?</Trans>}
                    answer={
                        <Trans>
                            Budgie waits until it has the prices it needs around your trades, and those load in the background. Once they
                            are in, the split is applied. Your trades are never sent anywhere to do this.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>What if I sold the holding before the split?</Trans>}
                    answer={
                        <Trans>
                            If you sold all of it before the split, you held no shares that day, so Budgie adds nothing. If you sold part of
                            it, only the shares you still held are split.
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
