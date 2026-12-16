/* eslint-disable max-lines-per-function */
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Database, Lock, Mobile } from 'reicon-react';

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

export default async function DatabaseBackupFeaturePage(props: PageLangParam) {
    const { lang } = await props.params;
    const i18n = initLingui(lang);

    const featureName = i18n._(FEATURE_METADATA.name);
    const storyAlt = t(i18n)`Budgie Settings screen showing Backup file with a Back up button, Share a backup file and Restore from file`;

    return (
        <FeaturePageShell lang={lang} meta={FEATURE_METADATA}>
            <FeaturePageHero
                breadcrumbs={<FeatureBreadcrumbs current={featureName} locale={lang} />}
                heading={<Trans>Back up everything in one file</Trans>}
                tagline={
                    <Trans>
                        Capture the whole Budgie database as one compressed file, locked with your PIN when you set one, and put it back on
                        another device. You don&apos;t need a Budgie account. Budgie doesn&apos;t keep a copy of your backup.
                    </Trans>
                }
            >
                <FeaturePageHero.Shot alt={storyAlt} locale={lang} scene="database-backup-1" slug="database-backup" />
            </FeaturePageHero>

            <FeatureStory>
                <FeatureStory.Intro heading={<Trans>Where a server would be, there is a file</Trans>}>
                    <Trans>
                        Settings has Share a backup file and Restore from file. Between them they move your data without a hosted account.
                    </Trans>
                </FeatureStory.Intro>

                <FeatureStory.Step title={<Trans>One file holds the database</Trans>}>
                    <Trans>
                        Share a backup file copies the database behind the app, including every transaction, account, category, tag and
                        setting, and opens the system share sheet with a compressed, dated backup file. Back up saves the same kind of file
                        to a folder you pick. Set a PIN and that same PIN is what the file is encrypted with.
                    </Trans>
                </FeatureStory.Step>
                <FeatureStory.Shot alt={storyAlt} locale={lang} scene="database-backup-1" slug="database-backup">
                    <FeatureStory.Callout y={0.346}>
                        <Trans>Writes the whole database</Trans>
                    </FeatureStory.Callout>
                </FeatureStory.Shot>

                <FeatureStory.Step title={<Trans>Restore replaces what is there</Trans>}>
                    <Trans>
                        Tap Restore from file and pick the backup. Budgie warns you that it will replace all current data and can&apos;t be
                        undone. After you confirm, a PIN-locked backup asks for the PIN it was made with, which becomes your app PIN. Budgie
                        then swaps in the data and restarts. Backups from some older versions of Budgie can&apos;t be restored.
                    </Trans>
                </FeatureStory.Step>
                <FeatureStory.Shot alt={storyAlt} locale={lang} scene="database-backup-1" slug="database-backup">
                    <FeatureStory.Callout y={0.404}>
                        <Trans>Restore from a backup file</Trans>
                    </FeatureStory.Callout>
                </FeatureStory.Shot>

                <FeatureStory.Step title={<Trans>Your file, your storage</Trans>}>
                    <Trans>
                        The share sheet is the last step Budgie takes part in. Send the file to Files, iCloud Drive, a Drive folder or a USB
                        stick, and keep as many dated copies as you want — the name carries the date and time, so exports never collide.
                    </Trans>
                </FeatureStory.Step>
            </FeatureStory>

            <FeatureSpecTiles heading={<Trans>Small enough to carry anywhere</Trans>}>
                <FeatureSpecTiles.Tile title={<Trans>file holds everything</Trans>} value={<Trans>One</Trans>}>
                    <Trans>Transactions, accounts, categories, tags and settings travel together.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>accounts needed</Trans>} value="0">
                    <Trans>Share a backup file on one phone and restore it on the next, with no upload to Budgie.</Trans>
                </FeatureSpecTiles.Tile>
                <FeatureSpecTiles.Tile title={<Trans>name on every backup file</Trans>} value={<Trans>Dated</Trans>}>
                    <Trans>Each copy carries its date and time, so none overwrites another.</Trans>
                </FeatureSpecTiles.Tile>
            </FeatureSpecTiles>

            <FeatureProof
                crop={
                    <FeatureProof.Crop
                        alt={t(i18n)`Budgie Settings rows for Backup file, Share a backup file and Restore from file`}
                        locale={lang}
                        scene="database-backup-1"
                        slug="database-backup"
                        y={0.35}
                    />
                }
                heading={<Trans>Back up and restore in Settings</Trans>}
                lede={<Trans>Share a backup file and Restore from file are both in Settings.</Trans>}
            >
                <FeatureProof.Fact icon={Mobile}>
                    <Trans>Back up on one phone, restore on another</Trans>
                </FeatureProof.Fact>
                <FeatureProof.Fact icon={Lock}>
                    <Trans>Locked with your PIN when you set one</Trans>
                </FeatureProof.Fact>
                <FeatureProof.Source />
            </FeatureProof>

            <FeatureBenefits>
                <FeatureBenefits.Benefit icon={Database} title={<Trans>Everything in one file</Trans>}>
                    <Trans>One compressed file holds every transaction, account, category, tag and setting on your phone</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Lock} title={<Trans>Locked with your PIN</Trans>}>
                    <Trans>Set a PIN and the backup is locked with it — no vendor format, no conversion step</Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Benefit icon={Mobile} title={<Trans>Move to a new phone</Trans>}>
                    <Trans>
                        Move to a new phone by signing in to the same Apple ID on iOS, or by sharing a backup file from the old one and
                        restoring it on the new one, with no Budgie account on either side
                    </Trans>
                </FeatureBenefits.Benefit>
                <FeatureBenefits.Included>
                    <FeatureBenefits.Item>
                        <Trans>
                            Restore from the same Settings list: pick the file, confirm the destructive replace, the app restarts on it
                        </Trans>
                    </FeatureBenefits.Item>
                    <FeatureBenefits.Item>
                        <Trans>The export leaves through the system share sheet — Files, iCloud Drive, Drive, Dropbox or a USB stick</Trans>
                    </FeatureBenefits.Item>
                </FeatureBenefits.Included>
            </FeatureBenefits>

            <FeatureDetails>
                <FeatureDetails.Item title={<Trans>Why a backup file beats a vendor backup</Trans>}>
                    <p>
                        <Trans>
                            Cloud apps do &ldquo;backups&rdquo; by holding all your data on their servers. Budgie hands you the database
                            file itself, and on iOS also copies it encrypted into your own iCloud. Where you put the file is your business.
                        </Trans>
                    </p>
                    <p>
                        <Trans>
                            Restore lives in the same Settings list as the export. Pick the file, confirm the warning that it replaces
                            everything, and the app restarts on the restored database. No account is involved on either side.
                        </Trans>
                    </p>
                </FeatureDetails.Item>
                <FeatureDetails.Guides locale={lang} slugs={FEATURE_METADATA.relatedArticleSlugs} />
            </FeatureDetails>

            <FeatureFaq locale={lang}>
                <FeatureFaq.Item
                    question={<Trans>How do I restore on another device?</Trans>}
                    answer={
                        <Trans>
                            On iOS, sign in to the same Apple ID and your data syncs to the new device automatically. To restore from a file
                            instead, install Budgie, open Settings and tap Restore from file. Pick the backup file and confirm the warning.
                            If the backup is PIN-locked, Budgie then asks for the PIN it was made with and keeps it as the lock on the
                            restored data. A backup made without a PIN restores with no PIN set. Backups from some older versions of Budgie
                            can&apos;t be restored.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Is the backup file safe to upload to a cloud?</Trans>}
                    answer={
                        <Trans>
                            Treat the file as sensitive wherever it goes. With a PIN set, the file is locked with it, but a short PIN can be
                            guessed by someone who holds a copy. Without a PIN the file is readable. Either way it can include your saved
                            bank connections, so keep it somewhere you trust.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Can I have multiple backups?</Trans>}
                    answer={
                        <Trans>
                            Yes — every export is written with the date and time in its name, so files never overwrite each other. Snapshot
                            before a risky import or migration and keep the file around for rollback.
                        </Trans>
                    }
                />
                <FeatureFaq.Item
                    question={<Trans>Does Budgie auto-backup?</Trans>}
                    answer={
                        <Trans>
                            On iOS, yes — when iCloud is available, Budgie backs up and syncs to your own iCloud automatically. The iCloud
                            backup is protected separately from your PIN, and you can turn backup and sync off in Settings whenever you
                            like. On Android, export stays manual.
                        </Trans>
                    }
                />
            </FeatureFaq>
        </FeaturePageShell>
    );
}
