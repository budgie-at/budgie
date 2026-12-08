/* eslint-disable max-lines-per-function */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { CalendarTick, TickCircle, Wallet } from 'reicon-react';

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
    )`Budgie market screen for Budgie Example Holdings with a $120 price, a one-month price chart and Your position below it: a balance of 20 BGTX worth $2,400, a cost basis of $2,000 at an average of $100 per BGTX and a return of $400, or 20%`;

    return (
        <FeaturePageShell lang={lang} meta={FEATURE_METADATA}>
            <FeaturePageHero
                breadcrumbs={<FeatureBreadcrumbs current={featureName} locale={lang} />}
                heading={<Trans>Stock or ETF split? Your numbers stay correct</Trans>}
                tagline={
                    <Trans>
                        Budgie updates your share count, average cost and return after a split on its own, and your past trades stay exactly
                        as you entered them.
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
                lede={<Trans>10 shares bought at $200 each, $2,000 in total. Then a 2-for-1 split, and the price is now $120.</Trans>}
            >
                <FeatureVersus.Without title={<Trans>If the split is missed: −&#x2060;$800&nbsp;(−40%)</Trans>}>
                    <FeatureVersus.Item>
                        <Trans>Balance 10 BGTX</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Value $1,200</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Cost basis $2,000 (avg $200)</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Return −&#x2060;$800 · −40%</Trans>
                    </FeatureVersus.Item>
                </FeatureVersus.Without>
                <FeatureVersus.With title={<Trans>With Budgie: +&#x2060;$400&nbsp;(+20%)</Trans>}>
                    <FeatureVersus.Item>
                        <Trans>Balance 20 BGTX</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Value $2,400</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Cost basis $2,000 (avg $100)</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Return +&#x2060;$400 · 20%</Trans>
                    </FeatureVersus.Item>
                </FeatureVersus.With>
            </FeatureVersus>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={Wallet} title={<Trans>Average cost $100 on the $2,000 you paid</Trans>}>
                    <Trans>
                        The new shares arrive as a Balance Adjustment, a row that changes your share count but not your money, so what you
                        paid stays the same and your return comes out right
                    </Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={CalendarTick} title={<Trans>Older splits are fixed too</Trans>}>
                    <Trans>Budgie looks for splits back to your earliest trade, so a split from years ago is counted too</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={TickCircle} title={<Trans>Nothing to undo if you fixed it by hand</Trans>}>
                    <Trans>
                        If you already corrected the share count, Budgie counts your correction and adds only what is still missing
                    </Trans>
                </FeatureBenefits.Benefit>
            </FeatureBenefits>

            <FeatureDetails>
                <FeatureDetails.Item title={<Trans>When Budgie applies a split</Trans>}>
                    <p>
                        <Trans>
                            Budgie applies each split once, on the day of the split, as soon as it has the daily prices around your trades.
                            Until then, your share count stays as you entered it.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            It checks again after you add, edit or delete a buy or a sell, and after a sync brings in changes from another
                            device.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Item title={<Trans>Corrections and imported statements</Trans>}>
                    <p>
                        <Trans>
                            Budgie never changes an adjustment you added yourself. If a statement you import later records the split, Budgie
                            removes its own adjustment, so the new shares are never counted twice.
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
                    question={<Trans>What if I sold the holding before the split?</Trans>}
                    answer={
                        <Trans>
                            If you sold all of it before the split, you held no shares that day, so Budgie adds nothing. If you sold part of
                            it, only the shares you still held are split.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Do my original buys and sells stay untouched?</Trans>}
                    answer={
                        <Trans>
                            Yes. Budgie never edits your trades. The split arrives as a separate row, so your buys and sells keep the dates,
                            amounts and prices you entered.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Does it handle several splits over time?</Trans>}
                    answer={
                        <Trans>
                            Yes. Each split gets its own row on its own day, starting from the share count after the one before. Reverse
                            splits work the same way: in a 1-for-10 reverse split, 10 shares become 1 and your cost per share rises to
                            match.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Why has my split not shown up yet?</Trans>}
                    answer={
                        <Trans>
                            Budgie first loads the daily prices for your holding back to your earliest trade, in the background. Once they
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
