/* eslint-disable max-lines-per-function -- SEO page keeps unique content inline instead of registry-driven */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';

import { FeaturePageFaqItem } from '../../../../feature/component/feature-page-faq-item/feature-page-faq-item';
import { FeaturePageFaqSection } from '../../../../feature/component/feature-page-faq-section/feature-page-faq-section';
import { FeaturePageHeading } from '../../../../feature/component/feature-page-heading/feature-page-heading';
import { FeaturePageProse } from '../../../../feature/component/feature-page-prose/feature-page-prose';
import { FeaturePageSection } from '../../../../feature/component/feature-page-section/feature-page-section';
import { AppShot } from '../../../../generic/component/app-shot/app-shot';
import { PageLangParam, initLingui } from '../../../../i18n/init-lingui';
import { UseCaseBoundary } from '../../../../use-case/component/use-case-boundary/use-case-boundary';
import { UseCaseBreadcrumbs } from '../../../../use-case/component/use-case-breadcrumbs/use-case-breadcrumbs';
import { UseCaseHero } from '../../../../use-case/component/use-case-hero/use-case-hero';
import { UseCasePageShell } from '../../../../use-case/component/use-case-page-shell/use-case-page-shell';
import { UseCaseRoutine } from '../../../../use-case/component/use-case-routine/use-case-routine';
import { UseCaseScene } from '../../../../use-case/component/use-case-scene/use-case-scene';
import { UseCaseSecurityLink } from '../../../../use-case/component/use-case-security-link/use-case-security-link';
import { createUseCaseGenerateMetadata } from '../../../../use-case/utils/create-use-case-generate-metadata.util';

import { PRIVACY_FIRST_USE_CASE_METADATA } from './metadata';

export const generateMetadata = createUseCaseGenerateMetadata(PRIVACY_FIRST_USE_CASE_METADATA);

export default async function PrivacyFirstUseCasePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    return (
        <UseCasePageShell lang={lang} meta={PRIVACY_FIRST_USE_CASE_METADATA}>
            <UseCaseHero
                breadcrumbs={<UseCaseBreadcrumbs current={i18n._(PRIVACY_FIRST_USE_CASE_METADATA.title)} locale={lang} />}
                heading={<Trans>Track spending without signing up</Trans>}
                lede={
                    <Trans>
                        You can record expenses on your phone without giving Budgie an email address or connecting a bank. On iPhone and
                        iPad, check your iCloud settings before you start.
                    </Trans>
                }
            >
                <UseCaseScene
                    caption={
                        <Trans>Set a four-digit PIN to see this lock screen when you return to Budgie. App lock is off by default.</Trans>
                    }
                    motif={PRIVACY_FIRST_USE_CASE_METADATA.motif}
                >
                    <AppShot
                        alt={t(i18n)`Budgie lock screen with two of the four PIN dots filled`}
                        locale={lang}
                        priority
                        scene="pin-app-lock-1"
                        sizes="(min-width: 960px) 18.5rem, 14.5rem"
                        slug="pin-app-lock"
                    />
                </UseCaseScene>
            </UseCaseHero>

            <FeaturePageSection>
                <FeaturePageHeading>
                    <Trans>Choose where to keep your records</Trans>
                </FeaturePageHeading>
                <FeaturePageProse>
                    <Trans>
                        If you want to keep your spending history on one device, turn off both iCloud sync and iCloud backup in Budgie. On
                        Android, you can save a backup file yourself.
                    </Trans>
                </FeaturePageProse>
                <FeaturePageProse>
                    <Trans>
                        You can enter purchases by hand and review them offline. When you have internet access, Budgie can still check for
                        updates and look up prices, even if you have no bank connected.
                    </Trans>
                </FeaturePageProse>
            </FeaturePageSection>

            <UseCaseBoundary heading={<Trans>What updates automatically</Trans>}>
                <UseCaseBoundary.Item>
                    <Trans>
                        Budgie checks exchange rates, prices for the cryptocurrencies it lists and prices for securities you hold. These
                        checks can run in the background. Price requests for stocks and ETFs identify the securities you track.
                    </Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>
                        When you open the app, Budgie can request missing price history for assets in your accounts. Those requests also
                        identify the assets.
                    </Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>The app you install from the store checks for updates and can download them automatically.</Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>
                        On iPhone and iPad, iCloud sync and backup are on by default. When iCloud is available, sync keeps your devices up
                        to date and backup saves a copy you can restore.
                    </Trans>
                </UseCaseBoundary.Item>
            </UseCaseBoundary>

            <UseCaseBoundary heading={<Trans>What you can opt into</Trans>}>
                <UseCaseBoundary.Item>
                    <Trans>
                        Bank and exchange sync starts only after you connect an account. Monobank and Binance can then sync automatically.
                        For supported banks linked through Enable Banking, a page on budgie.at passes the sign-in result back to the app.
                    </Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>
                        AI features are off by default. If you turn them on, Budgie downloads the models it needs over Wi-Fi unless you
                        allow mobile data. The models run on your device.
                    </Trans>
                </UseCaseBoundary.Item>
                <UseCaseBoundary.Item>
                    <Trans>
                        With household sharing on iPhone or iPad, people you invite can see and edit the accounts you share, including their
                        transaction history.
                    </Trans>
                </UseCaseBoundary.Item>
            </UseCaseBoundary>

            <UseCaseRoutine
                heading={<Trans>Privacy settings worth checking</Trans>}
                lede={<Trans>Think about who can open your phone, see your screen or get a copy of your records.</Trans>}
                action={<UseCaseSecurityLink locale={lang} />}
            >
                <UseCaseRoutine.Step title={<Trans>Turn on app lock</Trans>}>
                    <Trans>
                        A four-digit PIN encrypts your records on the device. You can also use your face or fingerprint to unlock Budgie and
                        fall back to your PIN when needed.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Hide screen captures</Trans>}>
                    <Trans>
                        This optional setting is off by default. It hides many amounts when you switch apps, but some can stay visible,
                        including the account balance when you set up a debt. Names, merchants and categories stay visible. It also asks
                        your device to block screenshots and recordings. What your device can block depends on its operating system.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Choose your iCloud settings</Trans>}>
                    <Trans>
                        Sync and backup have separate switches in Settings. If you turn both off, make regular backups yourself so you have
                        a copy if you lose your phone.
                    </Trans>
                </UseCaseRoutine.Step>
                <UseCaseRoutine.Step title={<Trans>Protect manual backups</Trans>}>
                    <Trans>
                        Anyone who gets a backup you made without a PIN can read it. If you had a PIN when you made the backup, that PIN
                        encrypts the file. Either copy can contain bank access credentials.
                    </Trans>
                </UseCaseRoutine.Step>
            </UseCaseRoutine>

            <FeaturePageFaqSection locale={lang}>
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            No. You can track spending without registering. To use iCloud, you need an Apple account. To import transactions
                            automatically, you need to connect a supported bank or exchange.
                        </Trans>
                    }
                    question={<Trans>Do I need an account to use Budgie?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Budgie stores your records on your device. If you use iCloud sync or backup, your records also go to your iCloud
                            account. Household members can see the history of accounts you share with them.
                        </Trans>
                    }
                    question={<Trans>Where does my transaction history go?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            After repeated wrong guesses, Budgie makes you wait longer between attempts. Someone with a copy of your backup
                            can try PINs outside the app without those delays. Keep the file somewhere private.
                        </Trans>
                    }
                    question={<Trans>How strong is a four-digit PIN?</Trans>}
                />
            </FeaturePageFaqSection>
        </UseCasePageShell>
    );
}
