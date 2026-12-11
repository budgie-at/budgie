import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import Toast from 'react-native-toast-message';

import { useSingleFlight } from '../../@generic/hook/use-single-flight.hook';
import { createLazyServiceLoader } from '../../@generic/utils/create-lazy-service-loader.util';
import { toastOnFailure } from '../../@generic/utils/toast-on-failure.util';

const withDatabaseExportService = createLazyServiceLoader(
    () => import('../service/database-export.service'),
    ({ DatabaseExportService }) => ({ service: DatabaseExportService, layer: DatabaseExportService.layer })
);

export const useBackupActions = () => {
    const { t } = useLingui();
    const { isLoading, run } = useSingleFlight();

    const handleBackup = () =>
        void run(
            withDatabaseExportService(databaseExportService =>
                Effect.gen(function* () {
                    const saved = yield* databaseExportService.saveBackup();

                    if (saved) {
                        yield* Effect.sync(() => {
                            Toast.show({
                                type: 'success',
                                text1: t`Backup saved`,
                                text2: t`Saved to your chosen folder.`
                            });
                        });
                    }
                })
            ).pipe(toastOnFailure(t`Could not create a backup`))
        );
    const handleShare = () =>
        void run(withDatabaseExportService(service => service.exportAndShare()).pipe(toastOnFailure(t`Could not create a backup`)));

    return { isLoading, handleBackup, handleShare };
};
