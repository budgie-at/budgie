/* eslint-disable max-lines-per-function */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { CalendarTick, PenLine, ReceiptText } from 'reicon-react';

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
    )`Budgie account screen for Budgie Example Holdings: a balance of 20 BGTX worth $2,400 with a return of $400, or 20%, a Balance Adjustment row for the split and the original buy of 10 BGTX at $200 each below it, unchanged`;

    return (
        <FeaturePageShell lang={lang} meta={FEATURE_METADATA}>
            <FeaturePageHero
                breadcrumbs={<FeatureBreadcrumbs current={featureName} locale={lang} />}
                heading={
                    <Trans>
                        Stock or ETF split?
                        <br />
                        Your numbers add up
                    </Trans>
                }
                tagline={<Trans>Budgie automatically updates your share count, average cost and return after a split.</Trans>}
            >
                <FeaturePageHero.Shot
                    alt={heroShotAlt}
                    cropEnd={0.723}
                    desktopCropEnd={0.698}
                    locale={lang}
                    scene="stock-split-adjustment-1"
                    slug="stock-split-adjustment"
                />
            </FeaturePageHero>

            <FeatureVersus
                heading={<Trans>A 20% gain, not a 40% loss</Trans>}
                lede={
                    <Trans>
                        This is the holding on the screen above: 10 shares bought at $200 each, $2,000 in total. Then the stock had a
                        2-for-1 split, and the price today is $120.
                    </Trans>
                }
            >
                <FeatureVersus.Without title={<Trans>Not adjusted: −&#x2060;$800&nbsp;(−40%)</Trans>}>
                    <FeatureVersus.Item>
                        <Trans>Balance: 10 shares</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Value: $1,200</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Avg cost: $200</Trans>
                    </FeatureVersus.Item>
                </FeatureVersus.Without>
                <FeatureVersus.With title={<Trans>With Budgie: +&#x2060;$400&nbsp;(+20%)</Trans>}>
                    <FeatureVersus.Item>
                        <Trans>Balance: 20 shares</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Value: $2,400</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Avg cost: $100</Trans>
                    </FeatureVersus.Item>
                </FeatureVersus.With>
            </FeatureVersus>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={ReceiptText} title={<Trans>One row on the split day</Trans>}>
                    <Trans>
                        A $0.00 Balance Adjustment records each split you have not already fixed. Your past buys and sells stay untouched
                    </Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={CalendarTick} title={<Trans>Older splits count too</Trans>}>
                    <Trans>Budgie looks for splits back to your earliest trade, so even a split from years ago is applied</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={PenLine} title={<Trans>Keeps your manual fixes</Trans>}>
                    <Trans>If you already fixed the share count yourself, Budgie adds only what is still missing</Trans>
                </FeatureBenefits.Benefit>
            </FeatureBenefits>

            <FeatureDetails>
                <FeatureDetails.Item title={<Trans>When Budgie checks for splits</Trans>}>
                    <p>
                        <Trans>
                            Budgie checks your holding for splits when daily prices update, after you add, edit or delete a buy or a sell,
                            and after a sync brings in changes from another device. It applies each split once, dated the day of the split.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Item title={<Trans>Imported statements and older trades</Trans>}>
                    <p>
                        <Trans>
                            If a statement you import later records the split, Budgie removes its own adjustment, so the new shares are
                            never counted twice.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            If it cannot tell whether an older or imported trade was recorded in pre-split or post-split shares, Budgie
                            counts it the way that adds fewer shares, so an adjustment never gives you shares you do not have.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Item title={<Trans>The same result on every device</Trans>}>
                    <p>
                        <Trans>
                            With iCloud sync, every device reaches the same share count, and a device without price data yet holds off until
                            prices load.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Guides locale={lang} slugs={FEATURE_METADATA.relatedArticleSlugs} />
            </FeatureDetails>

            <FeatureFaq locale={lang}>
                <FeatureFaq.Item
                    question={<Trans>Does it handle several splits over time, including reverse splits?</Trans>}
                    answer={
                        <Trans>
                            Yes. Each split that still needs a correction gets its own row on its own day, starting from the share count
                            after the one before. Reverse splits work the same way: in a 1-for-10 reverse split, 10 shares become 1 and your
                            cost per share rises to match.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Why has my split not shown up yet?</Trans>}
                    answer={
                        <Trans>
                            Budgie first loads the daily prices for your holding back to your earliest trade, in the background. Until they
                            are in, your share count stays as you entered it. Your trades are never sent anywhere to do this.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Will the split look like a crash on the price chart?</Trans>}
                    answer={
                        <Trans>
                            No. Past prices reload for the split, so the line stays continuous and shows no drop on the split day.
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
            </FeatureFaq>
        </FeaturePageShell>
    );
}
