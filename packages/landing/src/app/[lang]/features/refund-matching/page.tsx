/* eslint-disable max-lines-per-function */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Coins, Link2, Refresh } from 'reicon-react';

import { FeatureBenefits } from '../../../../feature/component/feature-benefits/feature-benefits';
import { FeatureBreadcrumbs } from '../../../../feature/component/feature-breadcrumbs/feature-breadcrumbs';
import { FeatureDetails } from '../../../../feature/component/feature-details/feature-details';
import { FeatureFaq } from '../../../../feature/component/feature-faq/feature-faq';
import { FeaturePageHero } from '../../../../feature/component/feature-page-hero/feature-page-hero';
import { FeaturePageShell } from '../../../../feature/component/feature-page-shell/feature-page-shell';
import { FeatureStory } from '../../../../feature/component/feature-story/feature-story';
import { createFeatureGenerateMetadata } from '../../../../feature/utils/create-feature-generate-metadata.util';
import { PageLangParam, initLingui } from '../../../../i18n/init-lingui';

import { FEATURE_METADATA } from './metadata';

export const generateMetadata = createFeatureGenerateMetadata(FEATURE_METADATA);

export default async function RefundMatchingFeaturePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    const featureName = i18n._(FEATURE_METADATA.name);
    const pickerAlt = t(
        i18n
    )`Budgie Convert to Refund picker with one expense row selected and checked, and the Link refund button now enabled`;

    return (
        <FeaturePageShell lang={lang} meta={FEATURE_METADATA}>
            <FeaturePageHero
                breadcrumbs={<FeatureBreadcrumbs current={featureName} locale={lang} />}
                heading={<Trans>Refunds find their purchase</Trans>}
                tagline={
                    <Trans>
                        When a merchant sends money back, Budgie pairs the refund with the expense it reverses. Your income stays honest and
                        your spending shows what you really paid.
                    </Trans>
                }
            />

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={Refresh} title={<Trans>Pairs as it syncs</Trans>}>
                    <Trans>
                        A refund that fits a purchase pairs with it as it syncs or imports, so spending shows what you really paid
                    </Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Link2} title={<Trans>Handles look-alike charges</Trans>}>
                    <Trans>Identical twin charges are balanced, not picked at random</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Coins} title={<Trans>Partial and fee refunds</Trans>}>
                    <Trans>A purchase can take several refunds, and a refunded bank fee pairs with the fee</Trans>
                </FeatureBenefits.Benefit>
            </FeatureBenefits>

            <FeatureStory>
                <FeatureStory.Intro heading={<Trans>Pair a refund manually</Trans>}>
                    <Trans>
                        Once paired, budgets and spending analytics count the purchase net of its refunds, under its original category.
                    </Trans>
                </FeatureStory.Intro>

                <FeatureStory.Step title={<Trans>Pick the purchase</Trans>}>
                    <Trans>Long-press an income row, choose Convert to Refund, and pick the expense it reverses.</Trans>
                </FeatureStory.Step>
                <FeatureStory.Shot alt={pickerAlt} locale={lang} scene="convert-to-refund-2" slug="convert-to-refund">
                    <FeatureStory.Callout x={0.86} y={0.408}>
                        <Trans>Pick the expense it reverses</Trans>
                    </FeatureStory.Callout>
                </FeatureStory.Shot>

                <FeatureStory.Step title={<Trans>Link it</Trans>}>
                    <Trans>Tap Link refund.</Trans>
                </FeatureStory.Step>
                <FeatureStory.Shot alt={pickerAlt} locale={lang} scene="convert-to-refund-2" slug="convert-to-refund">
                    <FeatureStory.Callout x={0.86} y={0.871}>
                        <Trans>Link refund enables on selection</Trans>
                    </FeatureStory.Callout>
                </FeatureStory.Shot>
            </FeatureStory>

            <FeatureDetails>
                <FeatureDetails.Item title={<Trans>How refund pairing works</Trans>}>
                    <p>
                        <Trans>
                            A single exact amount match wins first. Next, identical charges are balanced against identical refunds. Last, a
                            remaining refund can go to the best-fitting earlier purchase that can still take it, judged by fit and
                            confidence before date. A purchase never takes back more than it cost, and it must be dated on or before the
                            refund.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Guides locale={lang} slugs={FEATURE_METADATA.relatedArticleSlugs} />
            </FeatureDetails>

            <FeatureFaq locale={lang}>
                <FeatureFaq.Item
                    question={<Trans>What if Budgie picks the wrong expense?</Trans>}
                    answer={
                        <Trans>
                            Open the refunded purchase and choose Undo Refund. The refund and the purchase become separate entries again,
                            and Budgie will not pair that refund automatically a second time. Then pair it yourself with Convert to Refund.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Does it handle partial refunds?</Trans>}
                    answer={
                        <Trans>
                            Yes. One purchase can take several refunds as long as together they stay within what you paid. The purchase
                            shows the refunded amount and the net that remains.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>What happens to my budget and spending totals?</Trans>}
                    answer={
                        <Trans>
                            A paired refund is netted against its purchase instead of being counted as income. Budgets and spending
                            analytics show the net amount under the purchase&apos;s original category.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>What if Budgie is not sure which purchase a refund belongs to?</Trans>}
                    answer={
                        <Trans>
                            Budgie only pairs a refund with a purchase that can cover it. A refund it cannot place stays income while it is
                            unpaired. A later sync or import can still pair it, or you can pair it yourself.
                        </Trans>
                    }
                />
            </FeatureFaq>
        </FeaturePageShell>
    );
}
