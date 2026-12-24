import { i18n } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import * as DocumentPicker from 'expo-document-picker';
import { ImpactFeedbackStyle } from 'expo-haptics';
import { useState } from 'react';

import { isNotEmptyString } from '@rnw-community/shared';

import { useOpenModal } from '../../@generic/hook/use-open-modal/use-open-modal.hook';
import { useProcessingHaptic } from '../../@generic/hook/use-processing-haptic.hook';
import { useSingleFlight } from '../../@generic/hook/use-single-flight.hook';
import { useVibration } from '../../@generic/hook/use-vibration.hook';
import { confirmAlert } from '../../@generic/utils/confirm-alert/confirm-alert.util';
import { toastOnFailure } from '../../@generic/utils/toast-on-failure.util';
import { withDatabaseImportService } from '../utils/with-database-import-service.util';

import { useImportErrorHandlers } from './use-import-error-handlers.hook';

const selectAndConfirmBackupRestore = <E, R>(
    onBeforeRestore: () => void,
    restoreUnencrypted: (uri: string) => Effect.Effect<void, E, R>,
    onEncryptedBackup: (uri: string) => void
) =>
    Effect.gen(function* () {
        const result = yield* Effect.promise(() =>
            DocumentPicker.getDocumentAsync({
                type: ['application/x-sqlite3', 'application/zip', 'application/octet-stream', '*/*'],
                copyToCacheDirectory: true
            })
        );
        const { uri } = result.assets?.at(0) ?? {};

        if (result.canceled || !isNotEmptyString(uri)) {
            return;
        }

        const isBackupUnencrypted = yield* withDatabaseImportService(databaseImportService =>
            databaseImportService.canOpenBackup(uri, null)
        );
        const confirmMessage = isBackupUnencrypted
            ? i18n._(msg`Restoring a backup replaces all current Budgie data. The app restarts afterwards. This can't be undone.`)
            : i18n._(
                  msg`Restoring a backup replaces all current Budgie data. This backup is protected by a PIN, which becomes your app PIN. The app restarts afterwards. This can't be undone.`
              );
        const confirmed = yield* confirmAlert({
            title: i18n._(msg`Restore backup?`),
            message: confirmMessage,
            confirmText: i18n._(msg`Restore`),
            cancelText: i18n._(msg`Cancel`),
            isDestructive: true
        });

        if (!confirmed) {
            return;
        }

        onBeforeRestore();

        if (isBackupUnencrypted) {
            yield* restoreUnencrypted(uri);

            return;
        }

        onEncryptedBackup(uri);
    });

export const useRestoreBackup = () => {
    const { t } = useLingui();
    const openImportBackupPin = useOpenModal('/import-backup-pin');
    const [, hapticImpact] = useVibration();
    const { isLoading, run } = useSingleFlight();
    const [isRestoring, setIsRestoring] = useState(false);

    useProcessingHaptic(isRestoring);

    const importErrorHandlers = useImportErrorHandlers(t`Could not select database backup`);

    const restoreFromUri = (uri: string, backupPin: string | null) =>
        Effect.sync(() => void setIsRestoring(true)).pipe(
            Effect.andThen(withDatabaseImportService(databaseImportService => databaseImportService.importFromUri(uri, backupPin))),
            Effect.ensuring(Effect.sync(() => void setIsRestoring(false)))
        );

    const importFromUri = (uri: string, backupPin: string | null) =>
        run(
            restoreFromUri(uri, backupPin).pipe(Effect.catchTags(importErrorHandlers), toastOnFailure(t`Could not select database backup`))
        );

    const handleSelectAndConfirm = () =>
        run(
            selectAndConfirmBackupRestore(
                () => void hapticImpact(ImpactFeedbackStyle.Heavy),
                uri => restoreFromUri(uri, null),
                uri =>
                    void openImportBackupPin(uri, backupPin => {
                        if (isNotEmptyString(backupPin)) {
                            void importFromUri(uri, backupPin);
                        }
                    })
            ).pipe(Effect.catchTags(importErrorHandlers), toastOnFailure(t`Could not select database backup`))
        );

    return { selectAndRestore: handleSelectAndConfirm, isLoading };
};
