/* eslint-disable max-lines, max-lines-per-function -- SEO page keeps unique content inline instead of registry-driven */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';

import { FeaturePageCategoryComparison } from '../../../feature/component/feature-page-category-comparison/feature-page-category-comparison';
import { FeaturePageFaqItem } from '../../../feature/component/feature-page-faq-item/feature-page-faq-item';
import { FeaturePageFaqSection } from '../../../feature/component/feature-page-faq-section/feature-page-faq-section';
import { FeaturePageHeading } from '../../../feature/component/feature-page-heading/feature-page-heading';
import { FeaturePageProse } from '../../../feature/component/feature-page-prose/feature-page-prose';
import { FeaturePageSection } from '../../../feature/component/feature-page-section/feature-page-section';
import { FeatureStory } from '../../../feature/component/feature-story/feature-story';
import { PillarHubBreadcrumbs } from '../../../feature/component/pillar-hub-breadcrumbs/pillar-hub-breadcrumbs';
import { PillarHubFeatureGrid } from '../../../feature/component/pillar-hub-feature-grid/pillar-hub-feature-grid';
import { PillarHubHeroBulletItem } from '../../../feature/component/pillar-hub-hero-bullet-item/pillar-hub-hero-bullet-item';
import { PillarHubHeroBulletList } from '../../../feature/component/pillar-hub-hero-bullet-list/pillar-hub-hero-bullet-list';
import { PillarHubHero } from '../../../feature/component/pillar-hub-hero/pillar-hub-hero';
import { PillarHubPageShell } from '../../../feature/component/pillar-hub-page-shell/pillar-hub-page-shell';
import { PillarHubSection } from '../../../feature/component/pillar-hub-section/pillar-hub-section';
import { createPillarHubGenerateMetadata } from '../../../feature/utils/create-pillar-hub-generate-metadata.util';
import { PageLangParam, initLingui } from '../../../i18n/init-lingui';

import { PRIVACY_PILLAR_HUB_METADATA } from './metadata';

export const generateMetadata = createPillarHubGenerateMetadata(PRIVACY_PILLAR_HUB_METADATA);

export default async function PrivacyPillarHubPage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    return (
        <PillarHubPageShell lang={lang} meta={PRIVACY_PILLAR_HUB_METADATA}>
            <PillarHubHero
                breadcrumbs={<PillarHubBreadcrumbs current={i18n._(PRIVACY_PILLAR_HUB_METADATA.title)} locale={lang} />}
                heading={<Trans>Private Expense Tracker — On Your Device, Not Our Cloud</Trans>}
                locale={lang}
                tagline={
                    <Trans>
                        No account to create, and Budgie doesn&apos;t keep a copy of your ledger. Eight privacy controls that keep your
                        financial history on your device, on iOS and Android.
                    </Trans>
                }
                updatedAt={PRIVACY_PILLAR_HUB_METADATA.updatedAt}
            >
                <PillarHubHeroBulletList>
                    <PillarHubHeroBulletItem>
                        <Trans>
                            Your data lives on your device and is encrypted with your PIN once you set one. On iOS, backup and sync to your
                            own iCloud account are on by default and you can turn them off in Settings
                        </Trans>
                    </PillarHubHeroBulletItem>
                    <PillarHubHeroBulletItem>
                        <Trans>No account required to start tracking</Trans>
                    </PillarHubHeroBulletItem>
                    <PillarHubHeroBulletItem>
                        <Trans>Set a PIN to lock Budgie. You can then turn on biometric unlock</Trans>
                    </PillarHubHeroBulletItem>
                    <PillarHubHeroBulletItem>
                        <Trans>
                            Optional screen protection: asks your phone to block captures and hides many amounts when you switch apps. Some
                            details stay visible
                        </Trans>
                    </PillarHubHeroBulletItem>
                    <PillarHubHeroBulletItem>
                        <Trans>Backups and sync in your own iCloud, or files in Google Drive or Dropbox</Trans>
                    </PillarHubHeroBulletItem>
                </PillarHubHeroBulletList>
            </PillarHubHero>

            <PillarHubSection>
                <PillarHubFeatureGrid>
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/monobank-sync`}
                        index={0}
                        tagline={<Trans>Direct API. No aggregator. Full transaction history to your device.</Trans>}
                        title={<Trans>Monobank Expense Tracker — Direct API Sync, No Aggregator</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/pin-app-lock`}
                        index={1}
                        tagline={
                            <Trans>
                                A 4-digit PIN guards the app, with a growing wait after wrong tries and optional fingerprint or face unlock.
                            </Trans>
                        }
                        title={<Trans>PIN App Lock — Nothing Opens Without Your PIN or Biometrics</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/biometric-authentication`}
                        index={2}
                        tagline={<Trans>Biometric unlock hands Budgie only a yes or no — your PIN stays the fallback.</Trans>}
                        title={<Trans>Face ID, Touch ID and Fingerprint Unlock</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/screenshot-protection`}
                        index={3}
                        tagline={
                            <Trans>
                                One optional switch asks your phone to block screen capture and hides many amounts when you switch apps.
                                Some details stay visible.
                            </Trans>
                        }
                        title={<Trans>Screenshot Protection — Fewer Amounts in App Previews</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/data-export`}
                        index={4}
                        tagline={<Trans>CSV for spreadsheets. A full database backup for restore. Both stay with you.</Trans>}
                        title={<Trans>Export Your Transactions, Plus a Full Backup</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/database-backup`}
                        index={5}
                        tagline={<Trans>One file. No account. Restore by picking it — encrypted if your PIN was set.</Trans>}
                        title={<Trans>Database Backup &amp; Restore</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/icloud-sync`}
                        index={6}
                        tagline={
                            <Trans>
                                Your iPhone and iPad stay in sync through your own iCloud account, which Apple runs and Budgie does not.
                            </Trans>
                        }
                        title={<Trans>iCloud Sync and Backup — No Budgie Account</Trans>}
                    />
                    <PillarHubFeatureGrid.Item
                        href={`/${lang}/features/family-sharing`}
                        index={7}
                        tagline={<Trans>Share the accounts and budgets you choose with family. Everything else stays private.</Trans>}
                        title={<Trans>Family Sharing — Share Only What You Choose</Trans>}
                    />
                </PillarHubFeatureGrid>
            </PillarHubSection>

            <FeaturePageSection>
                <FeaturePageHeading>
                    <Trans>Private Budget App — An Alternative to Vendor Clouds</Trans>
                </FeaturePageHeading>
                <FeaturePageProse>
                    <Trans>
                        Cloud-based personal finance apps mirror transactions to their own servers. Budgie keeps your ledger on your device
                        and has no account of its own. On iOS, sync and backup use your own iCloud account, which is Apple&apos;s service,
                        and the accounts and budgets you share go to the family members you invite. Budgie doesn&apos;t keep a copy of your
                        ledger.
                    </Trans>
                </FeaturePageProse>
                <FeaturePageCategoryComparison categoryLabel={<Trans>Cloud-based PFM apps</Trans>}>
                    <FeaturePageCategoryComparison.Row
                        budgieValue={<Trans>On your phone and in your own iCloud on iOS</Trans>}
                        competitorValue={<Trans>Vendor&apos;s cloud + aggregator</Trans>}
                        label={<Trans>Where transactions live</Trans>}
                    />
                    <FeaturePageCategoryComparison.Row
                        budgieValue={<Trans>No</Trans>}
                        competitorValue={<Trans>Yes — email + password</Trans>}
                        label={<Trans>Account required</Trans>}
                    />
                    <FeaturePageCategoryComparison.Row
                        budgieValue={<Trans>Optional, with a token or your own Enable Banking app</Trans>}
                        competitorValue={<Trans>Required, via aggregator</Trans>}
                        label={<Trans>Bank login</Trans>}
                    />
                    <FeaturePageCategoryComparison.Row
                        budgieValue={<Trans>None — there is no paid tier</Trans>}
                        competitorValue={<Trans>Monthly recurring</Trans>}
                        label={<Trans>Subscription</Trans>}
                    />
                    <FeaturePageCategoryComparison.Row
                        budgieValue={<Trans>On your phone</Trans>}
                        competitorValue={<Trans>In the vendor cloud</Trans>}
                        label={<Trans>AI runs</Trans>}
                    />
                    <FeaturePageCategoryComparison.Row
                        budgieValue={<Trans>Yes</Trans>}
                        competitorValue={<Trans>No</Trans>}
                        label={<Trans>Public source</Trans>}
                    />
                </FeaturePageCategoryComparison>
            </FeaturePageSection>

            <FeatureStory>
                <FeatureStory.Intro heading={<Trans>Where a private budget app keeps your money data</Trans>}>
                    <Trans>
                        Budgie&apos;s Settings screen has a group for your data and a Security group. Between them they show how it works.
                        There is one local database, no sign-in, and a lock you turn on yourself.
                    </Trans>
                </FeatureStory.Intro>

                <FeatureStory.Point>
                    <Trans>
                        Every account, transaction and category lives in a database on your phone, and the Storage row shows its size.
                        Budgie doesn&apos;t keep a copy.
                    </Trans>
                </FeatureStory.Point>

                <FeatureStory.Shot
                    alt={t(
                        i18n
                    )`Budgie Settings screen showing Storage, Backup file, Share a backup file and Restore from file, with App lock off and Hide screen captures switched off under Security`}
                    locale={lang}
                    scene="private-budget-app-alternative-1"
                    slug="private-budget-app-alternative"
                >
                    <FeatureStory.Callout index={0} y={0.233}>
                        <Trans>Stored locally on your device</Trans>
                    </FeatureStory.Callout>
                    <FeatureStory.Callout index={1} y={0.592}>
                        <Trans>App Lock, off by default</Trans>
                    </FeatureStory.Callout>
                </FeatureStory.Shot>

                <FeatureStory.Point>
                    <Trans>
                        This screen never asks who you are. There is no account, no email and no sign-in step, so Budgie has no profile of
                        you that a breach could expose.
                    </Trans>
                </FeatureStory.Point>
                <FeatureStory.Point>
                    <Trans>
                        App Lock is opt-in, and the PIN you set does double duty: it becomes the key the whole file is encrypted with. Until
                        you set one, the file is ordinary local storage — private to the app sandbox, but not encrypted.
                    </Trans>
                </FeatureStory.Point>
            </FeatureStory>

            <FeaturePageSection>
                <FeaturePageHeading>
                    <Trans>Budget App Without Bank Login — Direct API or Statement Import</Trans>
                </FeaturePageHeading>
                <FeaturePageProse>
                    <Trans>
                        Aggregators sit between you and your bank, mirroring every transaction to their servers. Budgie talks to Monobank
                        and Binance directly with keys you create, connects EU banks through your own Enable Banking app, or imports
                        statements you download yourself.
                    </Trans>
                </FeaturePageProse>
                <FeaturePageCategoryComparison categoryLabel={<Trans>Aggregator-based PFM apps</Trans>}>
                    <FeaturePageCategoryComparison.Row
                        budgieValue={<Trans>Kept on your device</Trans>}
                        competitorValue={<Trans>Access token held by aggregator</Trans>}
                        label={<Trans>Bank access</Trans>}
                    />
                    <FeaturePageCategoryComparison.Row
                        budgieValue={<Trans>Your own keys, your own Enable Banking app, or statement import</Trans>}
                        competitorValue={<Trans>OAuth via aggregator</Trans>}
                        label={<Trans>Sync method</Trans>}
                    />
                    <FeaturePageCategoryComparison.Row
                        budgieValue={<Trans>None, except EU banks through your own Enable Banking app</Trans>}
                        competitorValue={<Trans>Third-party aggregator service</Trans>}
                        label={<Trans>Aggregator middleman</Trans>}
                    />
                    <FeaturePageCategoryComparison.Row
                        budgieValue={<Trans>Your bank, plus Enable Banking for EU banks</Trans>}
                        competitorValue={<Trans>Bank + aggregator + app</Trans>}
                        label={<Trans>Bank breach impact</Trans>}
                    />
                    <FeaturePageCategoryComparison.Row
                        budgieValue={<Trans>Yes (statement import)</Trans>}
                        competitorValue={<Trans>Often no</Trans>}
                        label={<Trans>Works with offline-only banks</Trans>}
                    />
                    <FeaturePageCategoryComparison.Row
                        budgieValue={<Trans>Manual or scheduled</Trans>}
                        competitorValue={<Trans>Aggregator&apos;s clock</Trans>}
                        label={<Trans>Sync interval</Trans>}
                    />
                </FeaturePageCategoryComparison>
            </FeaturePageSection>

            <FeaturePageFaqSection locale={lang}>
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Budgie doesn&apos;t keep a copy of your ledger. Every transaction, category, and balance lives in a database on
                            your device, encrypted with your PIN once you set one. On iOS, iCloud backup and sync are on by default and use
                            your own iCloud account, which Apple runs. Only the accounts and budgets you choose to share reach the people
                            you invite. The app does make routine requests for exchange rates, asset prices, and update checks. Crypto price
                            requests include coins you don&apos;t own, while investment price requests identify the securities. Price
                            requests don&apos;t include your amounts or transactions. Stock and ETF searches send your search term to a
                            market data provider. Bank sync and AI model downloads happen only after you turn them on.
                        </Trans>
                    }
                    question={<Trans>Does Budgie send any financial data to a server?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            No account is required. You open the app and start tracking immediately. There is no sign-up screen, no email
                            address collected, and no login to keep track of.
                        </Trans>
                    }
                    question={<Trans>Do I need to create an account to use Budgie?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            On iOS, when iCloud is available, Budgie backs up and syncs to your own iCloud automatically. Both switches are
                            on by default and you can turn either off in Settings. The backup is protected separately from your PIN, and its
                            date and your device name are stored alongside the protected copy in your iCloud account, which Apple runs. You
                            can also export a file to iCloud Drive, Google Drive or Dropbox. Treat that file as sensitive, since without a
                            PIN it is readable and it can include your saved bank connections. Chosen accounts and budgets can be shared
                            with family through iCloud; the rest stay private to you. On Android, export stays manual.
                        </Trans>
                    }
                    question={<Trans>Where are my backups stored?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Budgie does not use third-party analytics or advertising tools. The source is available, so you can check what
                            the app sends.
                        </Trans>
                    }
                    question={<Trans>Does Budgie use third-party analytics or advertising tools?</Trans>}
                />
                <FeaturePageFaqItem
                    answer={
                        <Trans>
                            Set a PIN and Budgie encrypts the database with it. The PIN stays in your phone&apos;s secure storage and is not
                            sent anywhere. A 4-digit PIN has only 10,000 combinations, and the wait after wrong tries applies only inside
                            the app, so it is a barrier rather than a guarantee against someone who copies the file. The iCloud backup is
                            protected separately from your PIN, and sync uses iCloud&apos;s encrypted fields. How well they are protected
                            also depends on your Apple account. Without a PIN the local file is not encrypted, though it stays in
                            Budgie&apos;s private app storage.
                        </Trans>
                    }
                    question={<Trans>How is the on-device database encrypted?</Trans>}
                />
                <FeaturePageFaqItem
                    question={<Trans>How is Budgie different from cloud-based PFM apps?</Trans>}
                    answer={
                        <Trans>
                            Cloud-based PFM apps mirror your transactions to their servers, often through aggregators that hold your bank
                            credentials. Budgie works differently. Your ledger stays in storage you control, and setting a PIN encrypts that
                            file.
                        </Trans>
                    }
                />
                <FeaturePageFaqItem
                    question={<Trans>How does bank sync work without Budgie handling your bank data?</Trans>}
                    answer={
                        <Trans>
                            Budgie talks to Monobank&apos;s own API with a token you paste in, parses Erste PDF statements and PrivatBank
                            Excel exports on the device, and imports any other bank through generic CSV. EU banks connect through your own
                            Enable Banking app, which passes data from your bank to your phone. After you approve access at your bank,
                            budgie.at sends the sign-in result back to the app. Your transactions reach your phone through Enable Banking
                            without passing through Budgie&apos;s servers.
                        </Trans>
                    }
                />
                <FeaturePageFaqItem
                    question={<Trans>How does multi-device sync work?</Trans>}
                    answer={
                        <Trans>
                            On iOS your iPhone and iPad sync automatically through your own iCloud when it is available, and you can turn
                            that off in Settings. You can also share chosen accounts and budgets with family members through iCloud. They
                            can edit what you share, including its past transactions. Apple&apos;s iCloud carries the sync, not a Budgie
                            server. On Android there is no sync. Use Share a backup file in Settings to move your data through storage you
                            control.
                        </Trans>
                    }
                />
                <FeaturePageFaqItem
                    question={<Trans>How do I move my data to a new phone?</Trans>}
                    answer={
                        <Trans>
                            On iOS sign in to the same Apple ID and your data syncs to the new phone through your own iCloud. You can also
                            use Share a backup file on the old phone and Restore from file on the new one. Confirm that it replaces the
                            current data and, if the backup is PIN-protected, enter its PIN, which becomes your app PIN.
                        </Trans>
                    }
                />
                <FeaturePageFaqItem
                    question={<Trans>What happens if I lose my phone?</Trans>}
                    answer={
                        <Trans>
                            You can lose any changes saved only on that phone. On iPhone and iPad, you may be able to recover data that
                            successfully synced to iCloud or was included in a completed iCloud backup. On iOS and Android, you can restore
                            a backup file you saved elsewhere. If the file is PIN-protected, you need the PIN you used when you made it.
                            Budgie keeps no copy of your ledger.
                        </Trans>
                    }
                />
                <FeaturePageFaqItem
                    question={<Trans>Is the privacy claim verifiable?</Trans>}
                    answer={
                        <Trans>Yes — Budgie&apos;s source is public. Read the network code yourself: github.com/budgie-at/budgie.</Trans>
                    }
                />
                <FeaturePageFaqItem
                    question={<Trans>What about third-party aggregators?</Trans>}
                    answer={
                        <Trans>
                            Aggregators sit between you and your bank, mirroring transactions to their servers. Monobank, Binance and
                            statement imports use none. EU banks connect through Enable Banking with an application you create yourself, and
                            your transactions reach your phone through Enable Banking without passing through Budgie&apos;s servers.
                        </Trans>
                    }
                />
                <FeaturePageFaqItem
                    question={<Trans>Is direct API more secure than OAuth?</Trans>}
                    answer={
                        <Trans>
                            Both can be secure when implemented correctly. The difference is the threat surface: direct tokens are
                            bank-to-you; aggregator OAuth adds a third party with an access token and your transaction stream.
                        </Trans>
                    }
                />
                <FeaturePageFaqItem
                    question={<Trans>Which banks have direct API support?</Trans>}
                    answer={
                        <Trans>
                            Monobank today; we add direct integrations as banks publish stable APIs. For everything else, statement import
                            (PDF, CSV, Excel) covers the gap.
                        </Trans>
                    }
                />
            </FeaturePageFaqSection>
        </PillarHubPageShell>
    );
}
