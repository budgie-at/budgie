import { makeLoggerLayer } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import * as Reactivity from 'effect/reactivity/Reactivity';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';

import { cloudSyncStateStoreLayer } from '../../../cloud-sync/layer/cloud-sync-state-store.layer';
import { databaseRestoreLanguageAtom } from '../../constant/database-restore-i18n.constant';
import { DatabaseSwapService } from '../../drizzle/service/database-swap.service';
import { getUnsupportedBackupMessage } from '../../drizzle/utils/get-unsupported-backup-message.util';
import { restoreDatabaseFromPickedBackup } from '../../drizzle/utils/restore-database-from-picked-backup.util';
import { setAsideUnopenableDatabase } from '../../drizzle/utils/set-aside-unopenable-database.util';
import { confirmAlert } from '../../utils/confirm-alert/confirm-alert.util';
import { isLoggingEnabled } from '../../utils/is-logging-enabled.util';
import { reloadApp } from '../../utils/reload-app.util';
import { DatabaseRestoreActions } from '../database-restore-actions/database-restore-actions';
import { DatabaseRestoreMessage } from '../database-restore-message/database-restore-message';
import { GroupedSurface } from '../grouped-surface/grouped-surface';
import { Page } from '../page/page';

import type { Edge } from 'react-native-safe-area-context';

export const DatabaseRestoreScreen = () => {
    const { t } = useLingui();
    const [isLoading, setIsLoading] = useState(false);
    const [backupError, setBackupError] = useState<string | null>(null);
    const safeEdges: Edge[] = ['top', 'bottom'];

    useAtomValue(databaseRestoreLanguageAtom);

    useEffect(() => {
        void SplashScreen.hideAsync();
    }, []);

    const handleRestore = () => {
        if (isLoading) {
            return Promise.resolve();
        }

        setIsLoading(true);
        setBackupError(null);

        const loggerLayer = makeLoggerLayer(isLoggingEnabled());

        return Effect.runPromise(
            restoreDatabaseFromPickedBackup().pipe(
                Effect.as(null),
                Effect.catchTags({
                    BackupArchiveMissingDatabaseError: () => Effect.succeed(t`This backup archive does not contain a Budgie database.`),
                    DatabaseOpenError: () => Effect.succeed(t`This backup could not be opened with your current PIN.`),
                    InsufficientStorageError: () => Effect.succeed(t`Not enough free storage to extract this backup.`),
                    UnsupportedBackupError: error => Effect.succeed(t(getUnsupportedBackupMessage(error)))
                }),
                Effect.tapDefect(() => Effect.logError('Unexpected database restore failure')),
                Effect.catchCause(() => Effect.succeed(t`Could not restore this backup`)),
                Effect.tap(nextBackupError => Effect.sync(() => void setBackupError(nextBackupError))),
                Effect.provide([loggerLayer, Reactivity.layer, cloudSyncStateStoreLayer, DatabaseSwapService.layer]),
                Effect.ensuring(Effect.sync(() => void setIsLoading(false)))
            )
        );
    };

    const handleRetry = () => {
        if (isLoading) {
            return;
        }

        void Effect.runPromise(reloadApp);
    };

    const handleStartFresh = () => {
        if (isLoading) {
            return Promise.resolve();
        }

        const startFresh = Effect.sync(() => {
            setIsLoading(true);
            setBackupError(null);
        }).pipe(
            Effect.andThen(setAsideUnopenableDatabase),
            Effect.andThen(reloadApp),
            Effect.catchCause(() => Effect.sync(() => void setBackupError(t`Budgie could not set your data aside. Please try again.`))),
            Effect.ensuring(Effect.sync(() => void setIsLoading(false)))
        );

        return Effect.runPromise(
            confirmAlert({
                title: t`Start with an empty file?`,
                message: t`Your current data can’t be reopened from Budgie.`,
                confirmText: t`Start fresh`,
                cancelText: t`Cancel`,
                isDestructive: true
            }).pipe(
                Effect.andThen(isConfirmed => (isConfirmed ? startFresh : Effect.void)),
                Effect.provide(cloudSyncStateStoreLayer)
            )
        );
    };

    return (
        <GroupedSurface>
            <Page
                safeEdges={safeEdges}
                contentClassName="pt-[72px]"
                footer={
                    <DatabaseRestoreActions
                        isLoading={isLoading}
                        onRetry={handleRetry}
                        onRestore={handleRestore}
                        onStartFresh={handleStartFresh}
                    />
                }
            >
                <DatabaseRestoreMessage error={backupError} />
            </Page>
        </GroupedSurface>
    );
};
