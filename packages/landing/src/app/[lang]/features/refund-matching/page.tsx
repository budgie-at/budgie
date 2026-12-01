/* eslint-disable max-lines-per-function */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Coins, Link2, ShieldCheck } from 'reicon-react';

import { FeatureBenefits } from '../../../../feature/component/feature-benefits/feature-benefits';
import { FeatureBreadcrumbs } from '../../../../feature/component/feature-breadcrumbs/feature-breadcrumbs';
import { FeatureDetails } from '../../../../feature/component/feature-details/feature-details';
import { FeatureFaq } from '../../../../feature/component/feature-faq/feature-faq';
import { FeaturePageHero } from '../../../../feature/component/feature-page-hero/feature-page-hero';
import { FeaturePageShell } from '../../../../feature/component/feature-page-shell/feature-page-shell';
import { FeatureStory } from '../../../../feature/component/feature-story/feature-story';
import { FeatureVersus } from '../../../../feature/component/feature-versus/feature-versus';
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
            >
                <FeaturePageHero.Shot alt={pickerAlt} locale={lang} scene="convert-to-refund-2" slug="convert-to-refund" />
            </FeaturePageHero>

            <FeatureStory>
                <FeatureStory.Intro heading={<Trans>From a stray credit to a netted purchase</Trans>}>
                    <Trans>Budgie pairs refunds on its own. When it needs your help, the same picker is one long-press away.</Trans>
                </FeatureStory.Intro>

                <FeatureStory.Step title={<Trans>A refund looks like income</Trans>}>
                    <Trans>
                        Your bank reports a refund as money coming in. Left alone, it inflates your income and leaves the original purchase
                        counted in full against your spending and budgets.
                    </Trans>
                </FeatureStory.Step>

                <FeatureStory.Step title={<Trans>Budgie picks the purchase</Trans>}>
                    <Trans>
                        An exact amount match comes first, when only one charge fits. If several identical charges fit, Budgie balances them
                        against the refunds. Otherwise it takes the best-fitting earlier purchase that can still take the refund. A ticket
                        number at the end of a title helps it tell look-alike charges apart.
                    </Trans>
                </FeatureStory.Step>

                <FeatureStory.Step title={<Trans>Pair one yourself</Trans>}>
                    <Trans>
                        Long-press an income row and choose Convert to Refund. Pick the expense it reverses and tap Link refund. Tap Undo
                        Refund on the refunded purchase to pull the two apart again.
                    </Trans>
                </FeatureStory.Step>
                <FeatureStory.Shot alt={pickerAlt} locale={lang} scene="convert-to-refund-2" slug="convert-to-refund">
                    <FeatureStory.Callout y={0.249}>
                        <Trans>Pick the expense it reverses</Trans>
                    </FeatureStory.Callout>
                    <FeatureStory.Callout y={0.907}>
                        <Trans>Link refund enables on selection</Trans>
                    </FeatureStory.Callout>
                </FeatureStory.Shot>

                <FeatureStory.Step title={<Trans>Spending shows the net</Trans>}>
                    <Trans>
                        The purchase shows how much came back, for example &quot;Refunded&quot; or the amount refunded and what is left net.
                        Budgets and spending analytics count the purchase net of its refunds, under its original category.
                    </Trans>
                </FeatureStory.Step>
            </FeatureStory>

            <FeatureVersus
                heading={<Trans>Why pairing beats a stray credit</Trans>}
                lede={<Trans>A refund is a reversal, not earnings. Here is what changes when Budgie pairs it.</Trans>}
            >
                <FeatureVersus.Without title={<Trans>Refund left as income</Trans>}>
                    <FeatureVersus.Item>
                        <Trans>Income looks higher than it was</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>The purchase still counts in full</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>The budget stays spent</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>You match each refund by hand</Trans>
                    </FeatureVersus.Item>
                </FeatureVersus.Without>
                <FeatureVersus.With title={<Trans>Budgie with refund matching</Trans>}>
                    <FeatureVersus.Item>
                        <Trans>The refund attaches to its purchase</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Spending shows what you really paid</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>The budget gets the money back</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Refunds pair as they sync or import</Trans>
                    </FeatureVersus.Item>
                </FeatureVersus.With>
            </FeatureVersus>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={Link2} title={<Trans>Handles look-alike charges</Trans>}>
                    <Trans>Identical twin charges are balanced, not picked at random</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Coins} title={<Trans>Partial and fee refunds</Trans>}>
                    <Trans>A purchase can take several refunds, and a refunded bank fee pairs with the fee</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={ShieldCheck} title={<Trans>Your undo sticks</Trans>}>
                    <Trans>A refund you unpair is never paired again automatically</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Included>
                    <FeatureBenefits.Item>
                        <Trans>Refunds that are not larger than the purchase they reverse</Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>A refund summary on the purchase with the refunded and net amounts</Trans>
                    </FeatureBenefits.Item>
                </FeatureBenefits.Included>
            </FeatureBenefits>

            <FeatureDetails>
                <FeatureDetails.Item title={<Trans>How refund pairing works</Trans>}>
                    <p>
                        <Trans>
                            Budgie looks for the expense each refund reverses. A single exact amount match wins first. Next, identical
                            charges are balanced against identical refunds. Last, each remaining refund goes to the best-fitting earlier
                            purchase that can still take it, judged by fit and confidence before date. A purchase never takes back more than
                            it cost, and it must be dated on or before the refund.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            Bank fees follow the same idea. A refunded fee pairs with the fee on the original payment, so a refunded
                            purchase and its refunded fee can both be netted. Pairing sits next to transfer consolidation, and both leave
                            ambiguous rows as they arrived.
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
                    question={<Trans>Can I pair a refund manually?</Trans>}
                    answer={
                        <Trans>
                            Yes. Long-press the income row, choose Convert to Refund, pick the expense it reverses and tap Link refund. The
                            list is limited to expenses that can take the refund.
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
