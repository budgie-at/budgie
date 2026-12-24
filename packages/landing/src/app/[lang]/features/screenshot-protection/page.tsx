/* eslint-disable max-lines-per-function */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { EyeOff, ShieldCheck, ToggleOn } from 'reicon-react';

import { FeatureBenefits } from '../../../../feature/component/feature-benefits/feature-benefits';
import { FeatureBreadcrumbs } from '../../../../feature/component/feature-breadcrumbs/feature-breadcrumbs';
import { FeatureDetails } from '../../../../feature/component/feature-details/feature-details';
import { FeatureFaq } from '../../../../feature/component/feature-faq/feature-faq';
import { FeaturePageHero } from '../../../../feature/component/feature-page-hero/feature-page-hero';
import { FeaturePageShell } from '../../../../feature/component/feature-page-shell/feature-page-shell';
import { FeatureProof } from '../../../../feature/component/feature-proof/feature-proof';
import { FeatureSpecTiles } from '../../../../feature/component/feature-spec-tiles/feature-spec-tiles';
import { FeatureStory } from '../../../../feature/component/feature-story/feature-story';
import { createFeatureGenerateMetadata } from '../../../../feature/utils/create-feature-generate-metadata.util';
import { PageLangParam, initLingui } from '../../../../i18n/init-lingui';

import { FEATURE_METADATA } from './metadata';

export const generateMetadata = createFeatureGenerateMetadata(FEATURE_METADATA);

export default async function ScreenshotProtectionFeaturePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    const featureName = i18n._(FEATURE_METADATA.name);
    const firstShotAlt = t(
        i18n
    )`Budgie Settings screen showing the Security section with App lock off above the Hide screen captures switch turned on`;

    return (
        <FeaturePageShell lang={lang} meta={FEATURE_METADATA}>
            <FeaturePageHero
                breadcrumbs={<FeatureBreadcrumbs current={featureName} locale={lang} />}
                heading={<Trans>Show fewer amounts when you switch apps</Trans>}
                tagline={
                    <Trans>
                        One optional switch in Settings → Security asks your phone to block screenshots and screen recordings. It also hides
                        many amounts when Budgie is not the active app, but not all of them.
                    </Trans>
                }
            >
                <FeaturePageHero.Shot alt={firstShotAlt} locale={lang} scene="screenshot-protection-1" slug="screenshot-protection" />
            </FeaturePageHero>

            <FeatureStory>
                <FeatureStory.Intro heading={<Trans>What the switch does</Trans>}>
                    <Trans>
                        Screenshot Protection is the Hide screen captures switch in Settings → Security. Turned on, it does two things: your
                        phone is asked to block screen capture, and many amounts are replaced with a placeholder while Budgie is not the
                        active app.
                    </Trans>
                </FeatureStory.Intro>

                <FeatureStory.Point>
                    <Trans>One switch, off by default, in Settings → Security.</Trans>
                </FeatureStory.Point>

                <FeatureStory.Shot alt={firstShotAlt} locale={lang} scene="screenshot-protection-1" slug="screenshot-protection">
                    <FeatureStory.Callout index={0} y={0.601}>
                        <Trans>App lock, right above</Trans>
                    </FeatureStory.Callout>
                    <FeatureStory.Callout index={1} y={0.657}>
                        <Trans>Hide screen captures: on</Trans>
                    </FeatureStory.Callout>
                </FeatureStory.Shot>

                <FeatureStory.Point>
                    <Trans>
                        Turn it on and Budgie asks the system to block screenshots and screen recordings of the app. Whether a capture is
                        blocked or comes out blank is up to your phone.
                    </Trans>
                </FeatureStory.Point>
                <FeatureStory.Point>
                    <Trans>
                        When Budgie stops being the active app, many amounts swap to a placeholder, most visibly in the app switcher. Some
                        can stay visible, including the account balance when you set up a debt.
                    </Trans>
                </FeatureStory.Point>
            </FeatureStory>

            <FeatureSpecTiles heading={<Trans>What to expect</Trans>}>
                <FeatureSpecTiles.Tile title={<Trans>masking when the app leaves the screen</Trans>} value={<Trans>Instant</Trans>}>
                    <Trans>Many amounts swap to a placeholder as soon as Budgie is not the active app.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>switch to turn it on</Trans>} value="1">
                    <Trans>It sits under App Lock in Settings, off until you enable it.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>amounts can stay visible</Trans>} value={<Trans>Some</Trans>}>
                    <Trans>
                        For example, the account balance when you set up a debt. Names, merchants and categories stay visible too.
                    </Trans>
                </FeatureSpecTiles.Tile>
            </FeatureSpecTiles>

            <FeatureProof
                crop={
                    <FeatureProof.Crop
                        alt={t(i18n)`Budgie Settings Security section with the App lock row above the Hide screen captures switch`}
                        locale={lang}
                        scene="screenshot-protection-1"
                        slug="screenshot-protection"
                        y={0.53}
                    />
                }
                heading={<Trans>Try it, then switch apps</Trans>}
                lede={
                    <Trans>
                        Turn it on and open the app switcher. Check the preview before you rely on it, because some details stay visible.
                    </Trans>
                }
            >
                <FeatureProof.Fact icon={ToggleOn}>
                    <Trans>One switch in Settings, under Security</Trans>
                </FeatureProof.Fact>
                <FeatureProof.Fact icon={EyeOff}>
                    <Trans>Many amounts show a placeholder</Trans>
                </FeatureProof.Fact>
                <FeatureProof.Source />
            </FeatureProof>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={EyeOff} title={<Trans>Many amounts hidden</Trans>}>
                    <Trans>Replaces many amounts with a placeholder when the app stops being active. Some stay visible</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={ShieldCheck} title={<Trans>Screen capture blocking</Trans>}>
                    <Trans>Asks your phone to block screenshots and screen recordings while it is on</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={ToggleOn} title={<Trans>One simple switch</Trans>}>
                    <Trans>One switch in Settings → Security</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Included>
                    <FeatureBenefits.Item>
                        <Trans>Screen protection is off by default</Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>Home-screen widgets also hide amounts while the PIN lock is on</Trans>
                    </FeatureBenefits.Item>
                </FeatureBenefits.Included>
            </FeatureBenefits>

            <FeatureDetails>
                <FeatureDetails.Item title={<Trans>Why a glance at the app switcher is a real privacy leak</Trans>}>
                    <p>
                        <Trans>
                            Swipe up to switch apps and whatever was on screen a moment ago can still be there in the preview — including
                            balances and amounts. Screenshot Protection replaces many of those numbers with a placeholder while Budgie
                            isn&apos;t the active app, but not all of them. Separately, it asks your phone to block captures while it&apos;s
                            on.
                        </Trans>
                    </p>
                    <p>
                        <Trans>Off by default. You turn it on with one switch in Settings → Security, with no per-screen settings.</Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Guides locale={lang} slugs={FEATURE_METADATA.relatedArticleSlugs} />
            </FeatureDetails>

            <FeatureFaq locale={lang}>
                <FeatureFaq.Item
                    question={<Trans>What does Screenshot Protection actually hide?</Trans>}
                    answer={
                        <Trans>
                            Many amounts switch to a placeholder while Budgie isn&apos;t the active app, most visibly in the app switcher.
                            Some can stay visible, including the account balance when you set up a debt. Names, merchants and categories
                            stay visible.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Does it block screenshots and screen recordings?</Trans>}
                    answer={
                        <Trans>
                            Yes, while the switch is on Budgie asks your phone to block screen capture. Exactly how a blocked capture looks,
                            blank or refused, depends on your phone.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Where do I turn it on?</Trans>}
                    answer={
                        <Trans>
                            In Settings → Security, turn on Hide screen captures. It&apos;s a single switch for the whole app, off by
                            default, with no per-screen configuration.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Does it work alongside the PIN lock?</Trans>}
                    answer={
                        <Trans>
                            Yes — the two settings are independent. PIN lock controls who can open the app. Screenshot Protection limits
                            some of what others can capture or glimpse from it.
                        </Trans>
                    }
                />
            </FeatureFaq>
        </FeaturePageShell>
    );
}
