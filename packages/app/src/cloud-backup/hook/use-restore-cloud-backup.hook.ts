import { ICloudErrorCode } from '@budgie/cloud-sync';
import { useAtomSet } from '@effect/atom-react/Hooks';
import { i18n } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { useSingleFlight } from '../../@generic/hook/use-single-flight.hook';
import { confirmAlert } from '../../@generic/utils/confirm-alert/confirm-alert.util';
import { showErrorToast } from '../../@generic/utils/show-error-toast/show-error-toast';
import { toastOnFailure } from '../../@generic/utils/toast-on-failure.util';
import { useImportErrorHandlers } from '../../import/hook/use-import-error-handlers.hook';
import { cloudRestoreFailureAtom } from '../constant/cloud-restore-failure-atom.constant';
import { CloudRestoreFailureEnum } from '../enum/cloud-restore-failure.enum';
import { CloudRestoreService } from '../service/cloud-restore.service';

const restoreCloudBackupFromRecord = (recordName: string, clearFailure: Effect.Effect<void>) =>
    Effect.gen(function* () {
        const confirmed = yield* confirmAlert({
            title: i18n._(msg`Restore from iCloud?`),
            message: i18n._(
                msg`Restoring replaces all current Budgie data. A copy of your current data is kept for 7 days. The app restarts afterwards.`
            ),
            confirmText: i18n._(msg`Restore`),
            cancelText: i18n._(msg`Cancel`),
            isDestructive: true
        });

        if (!confirmed) {
            return;
        }

        yield* clearFailure;

        const cloudRestoreService = yield* Effect.serviceOption(CloudRestoreService);

        if (Option.isSome(cloudRestoreService)) {
            yield* cloudRestoreService.value.restore(recordName);
        }
    });

export const useRestoreCloudBackup = () => {
    const { t } = useLingui();
    const { isLoading, run } = useSingleFlight();
    const setFailures = useAtomSet(cloudRestoreFailureAtom);
    const importErrorHandlers = useImportErrorHandlers(t`Could not restore from iCloud`);

    const markFailure = (recordName: string, failure: CloudRestoreFailureEnum | null) =>
        Effect.sync(() => void setFailures(failures => ({ ...failures, [recordName]: failure })));

    const restore = (recordName: string) =>
        run(
            restoreCloudBackupFromRecord(recordName, markFailure(recordName, null)).pipe(
                Effect.catchTags({
                    ...importErrorHandlers,
                    CloudBackupUnreadableError: () => markFailure(recordName, CloudRestoreFailureEnum.UNREADABLE),
                    CloudSyncTransportError: error => {
                        if (error.code === ICloudErrorCode.BACKUP_KEY_UNAVAILABLE) {
                            return markFailure(recordName, CloudRestoreFailureEnum.KEYCHAIN_UNAVAILABLE);
                        }
                        if (error.code === ICloudErrorCode.ENCRYPTED_DATA_RESET) {
                            return markFailure(recordName, CloudRestoreFailureEnum.UNREADABLE);
                        }
                        if (error.code === ICloudErrorCode.NETWORK_UNAVAILABLE) {
                            return Effect.sync(() => void showErrorToast(t`Could not restore from iCloud`, t`Waiting for network`));
                        }
                        if (error.code === ICloudErrorCode.QUOTA_EXCEEDED) {
                            return Effect.sync(() => void showErrorToast(t`Could not restore from iCloud`, t`iCloud storage full`));
                        }

                        return Effect.sync(() => void showErrorToast(t`Could not restore from iCloud`, t`iCloud unavailable`));
                    }
                }),
                toastOnFailure(t`Could not restore from iCloud`)
            )
        );

    return { restore, isLoading };
};
