/* eslint-disable max-lines-per-function -- SEO page keeps unique content inline instead of registry-driven */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { ArrowRight } from 'reicon-react';

import { FeaturePageFaqItem } from '../../../feature/component/feature-page-faq-item/feature-page-faq-item';
import { FeaturePageFaqSection } from '../../../feature/component/feature-page-faq-section/feature-page-faq-section';
import { FeaturePageHeading } from '../../../feature/component/feature-page-heading/feature-page-heading';
import { FeaturePageProse } from '../../../feature/component/feature-page-prose/feature-page-prose';
import { FeaturePageSection } from '../../../feature/component/feature-page-section/feature-page-section';
import { PillarHubBreadcrumbs } from '../../../feature/component/pillar-hub-breadcrumbs/pillar-hub-breadcrumbs';
import { PillarHubChoiceListItem } from '../../../feature/component/pillar-hub-choice-list-item/pillar-hub-choice-list-item';
import { PillarHubFeatureGrid } from '../../../feature/component/pillar-hub-feature-grid/pillar-hub-feature-grid';
import { PillarHubPageShell } from '../../../feature/component/pillar-hub-page-shell/pillar-hub-page-shell';
import { PillarHubSection } from '../../../feature/component/pillar-hub-section/pillar-hub-section';
import { PillarHubChoiceToneEnum } from '../../../feature/enum/pillar-hub-choice-tone.enum';
import { createPillarHubGenerateMetadata } from '../../../feature/utils/create-pillar-hub-generate-metadata.util';
import { AppShot } from '../../../generic/component/app-shot/app-shot';
import { UpdatedDate } from '../../../generic/component/updated-date/updated-date';
import { PageLangParam, initLingui } from '../../../i18n/init-lingui';
import { UseCaseFreeSource } from '../../../use-case/component/use-case-free-source/use-case-free-source';
import { UseCaseHero } from '../../../use-case/component/use-case-hero/use-case-hero';
import { UseCaseSceneDetail } from '../../../use-case/component/use-case-scene-detail/use-case-scene-detail';
import { UseCaseScene } from '../../../use-case/component/use-case-scene/use-case-scene';
import { UseCaseMotifEnum } from '../../../use-case/enum/use-case-motif.enum';
import { UseCaseSceneDetailEnum } from '../../../use-case/enum/use-case-scene-detail.enum';
import { UseCaseSceneFitEnum } from '../../../use-case/enum/use-case-scene-fit.enum';
import { PRIVACY_FIRST_USE_CASE_METADATA } from '../use-cases/privacy-first/metadata';

import { SECURITY_PILLAR_HUB_METADATA } from './metadata';
export const generateMetadata = createPillarHubGenerateMetadata(SECURITY_PILLAR_HUB_METADATA);
export default async function SecurityPillarHubPage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    return (
        <PillarHubPageShell lang={lang} meta={SECURITY_PILLAR_HUB_METADATA}>
            <UseCaseHero
                breadcrumbs={<PillarHubBreadcrumbs current={<Trans>Security</Trans>} locale={lang} />}
                heading={<Trans>How Budgie protects your data</Trans>}
                lede={
                    <Trans>
                        App lock and screen protection are off by default. On iPhone and iPad, iCloud backup and sync are on by default when
                        iCloud is available. You can change these settings independently.
                    </Trans>
                }
            >
                <UseCaseScene
                    caption={
                        <Trans>The Security section in Settings, with App lock off and the Hide screen captures switch turned off.</Trans>
                    }
                    fit={UseCaseSceneFitEnum.FULL}
                    motif={UseCaseMotifEnum.SHIELD}
                >
                    <UseCaseSceneDetail detail={UseCaseSceneDetailEnum.SECURITY_SETTINGS}>
                        <AppShot
                            alt={t(i18n)`Budgie Security settings: App lock set to Off and the Hide screen captures switch off`}
                            locale={lang}
                            priority
                            scene="database-backup-1"
                            sizes="(min-width: 960px) 32.5rem, 110vw"
                            slug="database-backup"
                        />
                    </UseCaseSceneDetail>
                </UseCaseScene>
            </UseCaseHero>
            <FeaturePageSection id="settings">
                <FeaturePageHeading>
                    <Trans>Security settings and their defaults</Trans>
                </FeaturePageHeading>
                <dl className="choice-list">
                    <PillarHubChoiceListItem
                        state={<Trans>Off by default</Trans>}
                        title={<Trans>App lock with a PIN</Trans>}
                        tone={PillarHubChoiceToneEnum.NEUTRAL}
                    >
                        <Trans>
                            Set a four-digit PIN to encrypt the local database and lock Budgie when you leave the app. Removing the PIN also
                            removes that encryption.
                        </Trans>
                    </PillarHubChoiceListItem>
                    <PillarHubChoiceListItem
                        state={<Trans>Off by default</Trans>}
                        title={<Trans>Biometric unlock</Trans>}
                        tone={PillarHubChoiceToneEnum.NEUTRAL}
                    >
                        <Trans>
                            Use your face or fingerprint to unlock Budgie on a supported device. If that fails, enter your Budgie PIN. Your
                            device passcode won’t work here.
                        </Trans>
                    </PillarHubChoiceListItem>
                    <PillarHubChoiceListItem
                        state={<Trans>Off by default</Trans>}
                        title={<Trans>Hide screen captures</Trans>}
                        tone={PillarHubChoiceToneEnum.NEUTRAL}
                    >
                        <Trans>
                            Budgie asks your device to block screenshots and screen recordings. What it can block depends on the platform.
                            When you switch apps, Budgie hides many amounts, but some can stay visible, including the account balance when
                            you set up a debt. Names, merchants and categories stay visible.
                        </Trans>
                    </PillarHubChoiceListItem>
                    <PillarHubChoiceListItem
                        state={<Trans>On by default where available</Trans>}
                        title={<Trans>iCloud backup on iPhone and iPad</Trans>}
                        tone={PillarHubChoiceToneEnum.ACCENT}
                    >
                        <Trans>
                            Budgie saves a copy you can restore from iCloud and encrypts it separately from your PIN. iCloud also stores
                            details such as the backup date, device name and type, and app version.
                        </Trans>
                    </PillarHubChoiceListItem>
                    <PillarHubChoiceListItem
                        state={<Trans>On by default where available</Trans>}
                        title={<Trans>iCloud sync on iPhone and iPad</Trans>}
                        tone={PillarHubChoiceToneEnum.ACCENT}
                    >
                        <Trans>
                            Sync keeps your records up to date across your own devices signed in to the same Apple account. It excludes bank
                            connection credentials. Sharing with someone else requires a separate invitation.
                        </Trans>
                    </PillarHubChoiceListItem>
                    <PillarHubChoiceListItem
                        state={<Trans>Off until you invite someone</Trans>}
                        title={<Trans>Household sharing</Trans>}
                        tone={PillarHubChoiceToneEnum.NEUTRAL}
                    >
                        <Trans>
                            People you invite can see and edit the accounts you share, including their transaction history. Everyone needs
                            an iPhone or iPad with iCloud.
                        </Trans>
                    </PillarHubChoiceListItem>
                </dl>
            </FeaturePageSection>
            <section className="container uc-chapter uc-chapter-grid">
                <div className="uc-chapter-copy">
                    <FeaturePageHeading>
                        <Trans>What your PIN protects</Trans>
                    </FeaturePageHeading>
                    <FeaturePageProse>
                        <Trans>
                            Budgie uses your PIN to encrypt the local database and keeps the PIN in secure storage on this device. The app
                            locks when you leave it. After five incorrect attempts, Budgie makes you wait 30 seconds. Further attempts can
                            extend the wait to an hour. These delays apply only inside Budgie. Someone with a copy of the database can try
                            PIN combinations without waiting. With a PIN set, widgets, Siri responses and budget alerts hide amounts.
                            Recurring payment reminders still include the amount, which may appear on your lock screen.
                        </Trans>
                    </FeaturePageProse>
                </div>
                <UseCaseScene
                    caption={<Trans>Budgie asks for your four-digit PIN on the lock screen.</Trans>}
                    motif={UseCaseMotifEnum.SHIELD}
                >
                    <AppShot
                        alt={t(i18n)`Budgie lock screen with two of the four PIN dots filled`}
                        locale={lang}
                        scene="pin-app-lock-1"
                        sizes="(min-width: 960px) 18.5rem, 14.5rem"
                        slug="pin-app-lock"
                    />
                </UseCaseScene>
            </section>
            <FeaturePageSection>
                <FeaturePageHeading>
                    <Trans>How manual and iCloud backups differ</Trans>
                </FeaturePageHeading>
                <FeaturePageProse>
                    <Trans>
                        A manual backup captures your database when you save or share the file. Without a PIN, anyone with the file can read
                        it. If you have a PIN, Budgie encrypts the database in the file with that PIN. Restoring it through Settings also
                        restores that PIN as your app PIN. Keep the file private because it can contain bank connection credentials. On
                        iPhone and iPad, Budgie encrypts your iCloud backup with a separate random key. Access to this copy depends on the
                        security of your Apple account. Your Budgie PIN does not protect it.
                    </Trans>
                </FeaturePageProse>
            </FeaturePageSection>
            <FeaturePageSection>
                <FeaturePageHeading>
                    <Trans>When the app connects to the internet</Trans>
                </FeaturePageHeading>
                <FeaturePageProse>
                    <Trans>
                        Even without a Budgie account or bank connection, the app automatically checks for updates and fetches exchange
                        rates, cryptocurrency prices and prices for investments you track. Requests for investment prices and price history
                        identify the assets involved. On iPhone and iPad, iCloud sync and backup also run automatically when available
                        unless you turn them off. Bank and exchange accounts sync automatically once you connect them. AI features are off
                        by default. If you enable them, Budgie downloads the files it needs over Wi-Fi unless you allow mobile data. When
                        you connect an EU bank through Enable Banking, a page on budgie.at forwards the sign-in result to the app. Your
                        transactions then come directly from Enable Banking. See the{' '}
                        <Link className="font-medium text-foreground underline underline-offset-4" href={`/${lang}/privacy`}>
                            privacy overview
                        </Link>
                        .
                    </Trans>
                </FeaturePageProse>
                <Link className="uc-context-link" href={`/${lang}/use-cases/privacy-first`}>
                    {i18n._(PRIVACY_FIRST_USE_CASE_METADATA.title)}
                    <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
            </FeaturePageSection>
            <PillarHubSection>
                <PillarHubFeatureGrid>
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/pin-app-lock`}
                        index={0}
                        tagline={<Trans>Learn when Budgie locks and how long you’ll wait after incorrect PIN attempts.</Trans>}
                        title={<Trans>App Lock With a PIN</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/biometric-authentication`}
                        index={1}
                        tagline={<Trans>Your device checks your face or fingerprint. You can still unlock Budgie with your PIN.</Trans>}
                        title={<Trans>Face ID, Touch ID and Fingerprint Unlock</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/screenshot-protection`}
                        index={2}
                        tagline={
                            <Trans>
                                One optional switch asks your phone to block screen capture and hides many amounts when you switch apps.
                                Some details stay visible.
                            </Trans>
                        }
                        title={<Trans>Screen Capture Protection</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/database-backup`}
                        index={3}
                        tagline={
                            <Trans>
                                Save a backup file and restore it later. The file is readable without a PIN if you saved it with app lock
                                off.
                            </Trans>
                        }
                        title={<Trans>Database Backup &amp; Restore</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/bank-integration-management`}
                        index={4}
                        tagline={<Trans>Update your Monobank connection once for the cards, jars and deposits that use it.</Trans>}
                        title={<Trans>Bank Connections</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/binance-sync`}
                        index={5}
                        tagline={<Trans>Connect Binance with read-only access to review balances, trades and rewards.</Trans>}
                        title={<Trans>Binance Sync</Trans>}
                    />
                </PillarHubFeatureGrid>
            </PillarHubSection>
            <UseCaseFreeSource locale={lang} />
            <FeaturePageFaqSection locale={lang}>
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Setting a PIN encrypts Budgie’s local database. Your device keeps the PIN in secure storage. Without a PIN, the
                            database stays in the app’s private storage without this extra encryption. Removing your PIN removes that
                            protection too.
                        </Trans>
                    }
                    question={<Trans>How is my data encrypted on the phone?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            If Budgie is already open and unlocked, the person can see what’s on screen. App lock requires your PIN or
                            biometric unlock when you return to Budgie. Without app lock, anyone using your unlocked device can open the
                            app. Recurring payment reminders can show amounts in either case. To hide many amounts in the app switcher, turn
                            on Hide screen captures in Settings. Some amounts, including the account balance when you set up a debt, can
                            still appear, as can names, merchants and categories.
                        </Trans>
                    }
                    question={<Trans>What happens if someone picks up my unlocked phone?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Anyone with a manual backup you exported without a PIN can read it. A PIN encrypts the database in the file, but
                            someone with a copy can try guesses outside the app without delays. Full backups can include bank connection
                            credentials. Your iCloud backup uses separate encryption and depends on your Apple account security.
                        </Trans>
                    }
                    question={<Trans>Are my backups safe if someone gets hold of the file?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Budgie stores your financial records on your device. If iCloud sync or backup is on, copies also go to your
                            iCloud account. Budgie does not keep a copy of your transaction history on its own servers. On Android, you can
                            save a manual backup file. iCloud sync, backup and household sharing are available only on iPhone and iPad.
                        </Trans>
                    }
                    question={<Trans>Does Budgie keep my data on a server?</Trans>}
                />
            </FeaturePageFaqSection>
            <UpdatedDate className="container uc-updated" date={SECURITY_PILLAR_HUB_METADATA.updatedAt} locale={lang} />
        </PillarHubPageShell>
    );
}
