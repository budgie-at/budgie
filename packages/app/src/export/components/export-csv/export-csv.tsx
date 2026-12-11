import { UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';

import { createLazyServiceLoader } from '../../../@generic/utils/create-lazy-service-loader.util';
import { SettingsActionRow } from '../../../settings/components/settings-action-row/settings-action-row';
import { useExportAction } from '../../hook/use-export-action.hook';
import { shareCacheFile } from '../../utils/share-cache-file.util';

import { ExportCsvSelector } from './export-csv.selector';

const withExporterService = createLazyServiceLoader(
    () => import('@budgie/import-export'),
    ({ ExporterService }) => ({ service: ExporterService, layer: ExporterService.layer })
);

export const ExportCsv = () => {
    const { t } = useLingui();
    const { isLoading, handleExport } = useExportAction({
        exportAction: withExporterService(exporterService =>
            Effect.gen(function* () {
                const csvContent = yield* exporterService.exportToCsv();

                yield* shareCacheFile(
                    'budgie-export',
                    'csv',
                    file =>
                        Effect.sync(() => {
                            file.create();
                            file.writeSync(csvContent);
                        }),
                    { mimeType: 'text/csv' }
                );
            })
        ),
        successTitle: t`CSV exported`,
        successMessage: t`Your transaction file is ready to share.`,
        errorTitle: t`Could not export CSV`
    });

    const handlePress = () => void handleExport();

    return (
        <SettingsActionRow
            title={t`Export CSV`}
            subtitle={t`Every transaction as a spreadsheet`}
            onPress={handlePress}
            icon={UserIconNameEnum.Upload}
            isLoading={isLoading}
            testID={ExportCsvSelector.ExportCard}
        />
    );
};
