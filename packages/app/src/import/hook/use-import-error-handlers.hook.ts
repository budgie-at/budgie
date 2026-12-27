import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';

import { getUnsupportedBackupMessage } from '../../@generic/drizzle/utils/get-unsupported-backup-message.util';
import { showErrorToast } from '../../@generic/utils/show-error-toast/show-error-toast';

import type { UnsupportedBackupError } from '../../@generic/drizzle/error/unsupported-backup.error';

export const useImportErrorHandlers = (title: string) => {
    const { t, i18n } = useLingui();

    return {
        UnsupportedBackupError: (error: UnsupportedBackupError) =>
            Effect.sync(() => void showErrorToast(title, i18n._(getUnsupportedBackupMessage(error)))),
        BackupArchiveMissingDatabaseError: () =>
            Effect.sync(() => void showErrorToast(title, t`This backup archive does not contain a Budgie database.`)),
        InsufficientStorageError: () => Effect.sync(() => void showErrorToast(title, t`Not enough free storage to extract this backup.`))
    };
};
