import { UserIconNameEnum, logAndContinue } from '@budgie/contracts';
import { i18n } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { ImpactFeedbackStyle } from 'expo-haptics';
import { useState } from 'react';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { DB_NAME } from '../../../@generic/drizzle/constant/db-name.constant';
import { useVibration } from '../../../@generic/hook/use-vibration.hook';
import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { confirmAlert } from '../../../@generic/utils/confirm-alert/confirm-alert.util';
import { createLazyServiceLoader } from '../../../@generic/utils/create-lazy-service-loader.util';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { useRestoreBackup } from '../../../import/hook/use-restore-backup.hook';
import { ForgotPinRecoveryRow } from '../forgot-pin-recovery-row/forgot-pin-recovery-row';
import { ForgotPinSheetSelector } from '../forgot-pin-sheet/forgot-pin-sheet.selector';

const withAppResetService = createLazyServiceLoader(
    () => import('../../../@generic/service/app-reset.service'),
    ({ AppResetService }) => ({ service: AppResetService, layer: AppResetService.layer })
);

const eraseAllDataAndRestart = (onBeforeErase: () => void, onEraseFailed: () => void) =>
    Effect.gen(function* () {
        const isConfirmed = yield* confirmAlert({
            title: i18n._(msg`Erase and start fresh?`),
            message: i18n._(msg`This deletes ${DB_NAME} and everything in it from this phone. It can't be undone.`),
            confirmText: i18n._(msg`Erase`),
            cancelText: i18n._(msg`Cancel`),
            isDestructive: true
        });

        if (!isConfirmed) {
            return;
        }

        yield* Effect.sync(onBeforeErase);
        yield* withAppResetService(appResetService => appResetService.clearAllDataAndRestart()).pipe(
            Effect.tapCause(() => Effect.sync(onEraseFailed)),
            toastOnFailure(i18n._(msg`Could not erase the data`))
        );
    });

export const ForgotPinRecoveryOptions = () => {
    const { t } = useLingui();
    const [isErasing, setIsErasing] = useState(false);
    const [, hapticImpact] = useVibration();

    const { selectAndRestore, isLoading: isRestoring } = useRestoreBackup();

    const handleErasePress = () => {
        appRuntime.runFork(
            logAndContinue(
                eraseAllDataAndRestart(
                    () => {
                        hapticImpact(ImpactFeedbackStyle.Heavy);
                        setIsErasing(true);
                    },
                    () => void setIsErasing(false)
                )
            )
        );
    };

    const isBusy = isRestoring || isErasing;

    return (
        <GroupedListSection>
            <ForgotPinRecoveryRow
                testID={ForgotPinSheetSelector.RestoreRow}
                icon={UserIconNameEnum.Archive}
                variant="secondary"
                title={t`Restore a backup`}
                description={t`One you exported with a PIN you remember`}
                disabled={isBusy}
                onPress={selectAndRestore}
            />
            <ForgotPinRecoveryRow
                testID={ForgotPinSheetSelector.EraseRow}
                icon={UserIconNameEnum.Trash2}
                variant="destructive"
                title={t`Erase and start fresh`}
                description={t`Deletes ${DB_NAME} from this phone`}
                disabled={isBusy}
                onPress={handleErasePress}
            />
        </GroupedListSection>
    );
};
