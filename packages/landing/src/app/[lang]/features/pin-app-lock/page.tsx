/* eslint-disable max-lines-per-function */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { FaceScanSquare, Key, Lock } from 'reicon-react';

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

export default async function PinAppLockFeaturePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    const featureName = i18n._(FEATURE_METADATA.name);
    const firstShotAlt = t(i18n)`Budgie lock screen on launch, showing Enter your PIN above four empty dots and a number keypad`;

    return (
        <FeaturePageShell lang={lang} meta={FEATURE_METADATA}>
            <FeaturePageHero
                breadcrumbs={<FeatureBreadcrumbs current={featureName} locale={lang} />}
                heading={<Trans>Lock the app and your data</Trans>}
                tagline={
                    <Trans>
                        A 4-digit PIN opens Budgie. After a few wrong tries the app makes you wait, and the PIN is tied to your data on this
                        device — there is no reset that hands it back.
                    </Trans>
                }
            >
                <FeaturePageHero.Shot alt={firstShotAlt} locale={lang} scene="pin-app-lock-2" slug="pin-app-lock" />
            </FeaturePageHero>

            <FeatureStory>
                <FeatureStory.Intro heading={<Trans>Nothing opens before the PIN</Trans>}>
                    <Trans>
                        Three frames: the keypad the app opens on, the four digits that open it, and the Settings group where you switch the
                        lock on.
                    </Trans>
                </FeatureStory.Intro>

                <FeatureStory.Step title={<Trans>The app opens on the lock screen</Trans>}>
                    <Trans>
                        With App Lock on, every route in the app redirects to this keypad until the PIN checks out — on every cold launch,
                        and again the moment the app goes to the background. There is nothing behind it to read: no balances, no transaction
                        list, no skip.
                    </Trans>
                </FeatureStory.Step>
                <FeatureStory.Shot alt={firstShotAlt} locale={lang} scene="pin-app-lock-2" slug="pin-app-lock">
                    <FeatureStory.Callout x={0.72} y={0.409}>
                        <Trans>Four slots, nothing typed</Trans>
                    </FeatureStory.Callout>
                    <FeatureStory.Callout x={0.8} y={0.566}>
                        <Trans>No skip, no PIN reset</Trans>
                    </FeatureStory.Callout>
                </FeatureStory.Shot>

                <FeatureStory.Step title={<Trans>Four digits, and a wait after wrong tries</Trans>}>
                    <Trans>
                        The fourth digit submits on its own — a wrong PIN clears the dots and says so. The first four wrong tries cost
                        nothing; the fifth wrong PIN starts the first wait, which is 30 seconds, then 1 minute, 5 minutes, 15 minutes and
                        finally 1 hour before the next try. The wait survives closing the app and restarting the phone, and a successful
                        fingerprint or face unlock resets it. There is no reset that hands the data back.
                    </Trans>
                </FeatureStory.Step>
                <FeatureStory.Shot
                    alt={t(i18n)`Budgie lock screen with two of the four PIN dots filled in while the PIN is typed`}
                    locale={lang}
                    scene="pin-app-lock-1"
                    slug="pin-app-lock"
                >
                    <FeatureStory.Callout x={0.72} y={0.409}>
                        <Trans>Two of four digits in</Trans>
                    </FeatureStory.Callout>
                    <FeatureStory.Callout x={0.8} y={0.566}>
                        <Trans>The fourth digit submits</Trans>
                    </FeatureStory.Callout>
                </FeatureStory.Shot>

                <FeatureStory.Step title={<Trans>You switch it on in Settings</Trans>}>
                    <Trans>
                        In Settings → Security, tap App lock and choose four digits. If your device has Face ID, Touch ID or Android
                        fingerprint or face unlock set up, Budgie then offers to use it — the keypad stays as the fallback. Hide screen
                        captures has its own switch.
                    </Trans>
                </FeatureStory.Step>
                <FeatureStory.Shot
                    alt={t(
                        i18n
                    )`Budgie Settings screen showing the Security section with App lock off above the Hide screen captures switch turned on`}
                    locale={lang}
                    scene="screenshot-protection-1"
                    slug="screenshot-protection"
                >
                    <FeatureStory.Callout y={0.601}>
                        <Trans>App lock: tap to set a PIN</Trans>
                    </FeatureStory.Callout>
                    <FeatureStory.Callout y={0.657}>
                        <Trans>Hide screen captures: on</Trans>
                    </FeatureStory.Callout>
                </FeatureStory.Shot>
            </FeatureStory>

            <FeatureSpecTiles heading={<Trans>What stands between you and your data</Trans>}>
                <FeatureSpecTiles.Tile title={<Trans>digits open the app and your data</Trans>} value="4">
                    <Trans>The same four digits are tied to your data on this device.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>wrong PINs before any wait</Trans>} value="4">
                    <Trans>The fifth wrong PIN starts a 30-second wait, and each one after that waits longer.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>re-lock when you leave the app</Trans>} value={<Trans>Instant</Trans>}>
                    <Trans>Switch away and the keypad is back when you return.</Trans>
                </FeatureSpecTiles.Tile>
            </FeatureSpecTiles>

            <FeatureProof
                crop={
                    <FeatureProof.Crop
                        alt={t(i18n)`Budgie lock screen with the title Enter your PIN, four empty PIN dots and a number keypad`}
                        locale={lang}
                        scene="pin-app-lock-2"
                        slug="pin-app-lock"
                        y={0.25}
                    />
                }
                heading={<Trans>See the lock for yourself</Trans>}
                lede={<Trans>Leave Budgie and come back. The keypad is the first thing you see.</Trans>}
            >
                <FeatureProof.Fact icon={Lock}>
                    <Trans>Leaving the app brings the keypad back</Trans>
                </FeatureProof.Fact>
                <FeatureProof.Fact icon={Key}>
                    <Trans>A wrong PIN clears the dots and says so</Trans>
                </FeatureProof.Fact>
                <FeatureProof.Source />
            </FeatureProof>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={Key} title={<Trans>A lock tied to your data</Trans>}>
                    <Trans>The PIN is tied to your data — not just a screen guard</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={FaceScanSquare} title={<Trans>Unlock with your face</Trans>}>
                    <Trans>Optional Face ID, Touch ID or Android fingerprint or face unlock, with the PIN as fallback</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Lock} title={<Trans>Locks when you leave</Trans>}>
                    <Trans>Re-locks the moment the app goes to background</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Included>
                    <FeatureBenefits.Item>
                        <Trans>
                            A 4-digit PIN, set from Settings → Security, with a wait that starts at the fifth wrong PIN and grows up to 1
                            hour
                        </Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>No &ldquo;forgot PIN&rdquo; recovery — that&apos;s the privacy guarantee</Trans>
                    </FeatureBenefits.Item>
                </FeatureBenefits.Included>
            </FeatureBenefits>

            <FeatureDetails>
                <FeatureDetails.Item title={<Trans>Why most app locks are decoration</Trans>}>
                    <p>
                        <Trans>
                            Many app locks are only a screen laid over your data. Budgie&apos;s PIN is built into how the app opens your
                            data, so the lock is not just a cover — and it adds a growing wait that slows down anyone guessing inside the
                            app.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            App goes to background → lock kicks in. Wrong PINs never lock you out forever, but the fifth wrong try and every
                            one after it makes you wait longer, and there is no reset that hands the data back (your call: keep the PIN
                            safe). A 4-digit PIN is a convenience lock, not a vault.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Guides locale={lang} slugs={FEATURE_METADATA.relatedArticleSlugs} />
            </FeatureDetails>

            <FeatureFaq locale={lang}>
                <FeatureFaq.Item
                    question={<Trans>What if I forget my PIN?</Trans>}
                    answer={
                        <Trans>
                            Budgie can&apos;t reset a forgotten PIN. A PIN-protected manual backup needs the PIN you used when you made it.
                            iCloud backup on iPhone and iPad is encrypted separately from your PIN and depends on your Apple Account&apos;s
                            security. It is not a guaranteed way to get your data back.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>How quickly does the app re-lock?</Trans>}
                    answer={
                        <Trans>
                            The moment the app goes to the background. There is no grace period and no inactivity setting to get wrong — the
                            next time you come back, the keypad is there.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Is biometric the same as PIN security?</Trans>}
                    answer={
                        <Trans>
                            Biometric unlock is your phone&apos;s Face ID, Touch ID or Android fingerprint or face check standing in for
                            typing the PIN. The PIN stays on the device and remains what protects your data on that device — biometrics are
                            a faster path to the same lock, not a second one. A successful scan also clears any wait caused by wrong PINs.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Does the lock work if my phone is jailbroken?</Trans>}
                    answer={
                        <Trans>
                            A jailbroken or rooted device with active malware can capture the PIN as you type it, and a 4-digit PIN has only
                            10,000 combinations. Don&apos;t unlock Budgie on a compromised device. The wait after wrong tries applies only
                            inside the app, so it does not slow down someone who has a copy of an encrypted backup file.
                        </Trans>
                    }
                />
            </FeatureFaq>
        </FeaturePageShell>
    );
}
