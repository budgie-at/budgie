/* eslint-disable max-lines-per-function */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Code, Gift, LockOpen, Server } from 'reicon-react';

import { FeatureBenefits } from '../../../../feature/component/feature-benefits/feature-benefits';
import { FeatureBreadcrumbs } from '../../../../feature/component/feature-breadcrumbs/feature-breadcrumbs';
import { FeatureDetails } from '../../../../feature/component/feature-details/feature-details';
import { FeatureFaq } from '../../../../feature/component/feature-faq/feature-faq';
import { FeaturePageHero } from '../../../../feature/component/feature-page-hero/feature-page-hero';
import { FeaturePageShell } from '../../../../feature/component/feature-page-shell/feature-page-shell';
import { FeatureProof } from '../../../../feature/component/feature-proof/feature-proof';
import { FeatureStory } from '../../../../feature/component/feature-story/feature-story';
import { FeatureVersus } from '../../../../feature/component/feature-versus/feature-versus';
import { createFeatureGenerateMetadata } from '../../../../feature/utils/create-feature-generate-metadata.util';
import { PageLangParam, initLingui } from '../../../../i18n/init-lingui';

import { FEATURE_METADATA } from './metadata';

export const generateMetadata = createFeatureGenerateMetadata(FEATURE_METADATA);

export default async function SubscriptionFreeBudgetAppPage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    const featureName = i18n._(FEATURE_METADATA.name);
    const firstShotAlt = t(i18n)`Budgie settings screen showing the full option set with no paywall and no subscription prompt`;

    return (
        <FeaturePageShell lang={lang} meta={FEATURE_METADATA}>
            <FeaturePageHero
                breadcrumbs={<FeatureBreadcrumbs current={featureName} locale={lang} />}
                heading={<Trans>Budgeting without another subscription</Trans>}
                tagline={
                    <Trans>
                        Recurring monthly fees turn budgeting into another bill. Budgie is completely free: every feature, no unlock, no
                        tier.
                    </Trans>
                }
            >
                <FeaturePageHero.Shot
                    alt={firstShotAlt}
                    locale={lang}
                    scene="subscription-free-budget-app-1"
                    slug="subscription-free-budget-app"
                />
            </FeaturePageHero>

            <FeatureStory>
                <FeatureStory.Intro heading={<Trans>What is not on this screen</Trans>}>
                    <Trans>One settings screen, and the thing worth noticing is the row that never appears on it.</Trans>
                </FeatureStory.Intro>

                <FeatureStory.Point>
                    <Trans>Privacy, Security, General and every group under them open in full, with no upgrade row in between.</Trans>
                </FeatureStory.Point>

                <FeatureStory.Shot
                    alt={firstShotAlt}
                    locale={lang}
                    scene="subscription-free-budget-app-1"
                    slug="subscription-free-budget-app"
                >
                    <FeatureStory.Callout index={0} y={0.16}>
                        <Trans>No upgrade banner here</Trans>
                    </FeatureStory.Callout>
                    <FeatureStory.Callout index={1} y={0.7}>
                        <Trans>No lock icons, no tiers</Trans>
                    </FeatureStory.Callout>
                </FeatureStory.Shot>

                <FeatureStory.Point>
                    <Trans>There is no subscription paywall in the tracker; every feature is free.</Trans>
                </FeatureStory.Point>
                <FeatureStory.Point>
                    <Trans>Bank sync and on-device AI are free too. The tracker itself never expires.</Trans>
                </FeatureStory.Point>
            </FeatureStory>

            <FeatureVersus
                heading={<Trans>Paying versus not paying</Trans>}
                lede={<Trans>A subscription asks you to keep paying to keep using the app. Budgie has no subscription.</Trans>}
            >
                <FeatureVersus.Without title={<Trans>With a subscription</Trans>}>
                    <FeatureVersus.Item>
                        <Trans>A fee that renews until you cancel</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Access that depends on staying subscribed</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Some features unlocked by a paid plan</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Another recurring cost to keep track of</Trans>
                    </FeatureVersus.Item>
                </FeatureVersus.Without>
                <FeatureVersus.With title={<Trans>Budgie</Trans>}>
                    <FeatureVersus.Item>
                        <Trans>Free, with no paid tier</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Your data stays in storage you control</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Bank sync and PDF or CSV import included</Trans>
                    </FeatureVersus.Item>
                    <FeatureVersus.Item>
                        <Trans>Core tracking works fully offline</Trans>
                    </FeatureVersus.Item>
                </FeatureVersus.With>
            </FeatureVersus>

            <FeatureProof
                crop={
                    <FeatureProof.Crop
                        alt={t(i18n)`Budgie Settings screen with the Security and General groups and no upgrade row`}
                        locale={lang}
                        scene="subscription-free-budget-app-1"
                        slug="subscription-free-budget-app"
                        y={0.3}
                    />
                }
                heading={<Trans>Look for the paywall</Trans>}
                lede={
                    <Trans>
                        Open any screen and try to find an upgrade prompt. Budgie is source-available, so you can check the code too.
                    </Trans>
                }
            >
                <FeatureProof.Fact icon={LockOpen}>
                    <Trans>No upgrade row, no tiers, no locked features</Trans>
                </FeatureProof.Fact>
                <FeatureProof.Fact icon={Server}>
                    <Trans>Free forever, with no recurring fee</Trans>
                </FeatureProof.Fact>
                <FeatureProof.Source />
            </FeatureProof>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={Gift} title={<Trans>Every feature is free</Trans>}>
                    <Trans>Every feature is included. There’s no subscription to renew or paid tier to unlock.</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Code} title={<Trans>Source you can read</Trans>}>
                    <Trans>
                        The app source is public on GitHub, so you can read how it works. Budgie is source-available under the O&apos;Saasy
                        license.
                    </Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Server} title={<Trans>Free forever, no recurring fee</Trans>}>
                    <Trans>We promise to keep Budgie free. There is no subscription behind it.</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Included>
                    <FeatureBenefits.Item>
                        <Trans>Nothing — there&apos;s nothing to stop. Nothing was ever paid for.</Trans>
                    </FeatureBenefits.Item>
                </FeatureBenefits.Included>
            </FeatureBenefits>

            <FeatureDetails>
                <FeatureDetails.Item title={<Trans>Why this matters</Trans>}>
                    <p>
                        <Trans>
                            Recurring monthly fees turn budgeting into another bill. Budgie is completely free — every feature, no unlock,
                            no tier.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Guides locale={lang} slugs={FEATURE_METADATA.relatedArticleSlugs} />
            </FeatureDetails>

            <FeatureFaq locale={lang}>
                <FeatureFaq.Item
                    question={<Trans>Is anything in Budgie paid?</Trans>}
                    answer={
                        <Trans>
                            No. Manual expense entry, bank PDF/CSV imports, multi-currency, debt tracking, analytics, AI features, and
                            direct bank-sync integrations are all free.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Does Budgie have ads or a paid tier?</Trans>}
                    answer={<Trans>No. There is no paid tier and no ads — every feature ships free in the app you install.</Trans>}
                />
                <FeatureFaq.Item
                    question={<Trans>Will Budgie start charging later?</Trans>}
                    answer={<Trans>No. We promise to keep Budgie free.</Trans>}
                />
                <FeatureFaq.Item
                    question={<Trans>How can I check that nothing is paid?</Trans>}
                    answer={
                        <Trans>
                            Open any screen and look for an upgrade prompt. The app source is public on GitHub, so you can also read it
                            yourself.
                        </Trans>
                    }
                />
            </FeatureFaq>
        </FeaturePageShell>
    );
}
