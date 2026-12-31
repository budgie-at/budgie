import { ExternalSourceEnum, UserIconNameEnum } from '@budgie/contracts';
import { isInitialSyncIncomplete } from '@budgie/sync';
import { useLingui } from '@lingui/react/macro';

import { isNotEmptyArray } from '@rnw-community/shared';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { LoadingContent } from '../../../@generic/component/loading-content/loading-content';
import { CSV_MIME_TYPES } from '../../../@generic/constant/csv-mime-types.constant';
import { createLazyServiceLoader } from '../../../@generic/utils/create-lazy-service-loader.util';
import { BankIntegrationSelector } from '../../../app/(main)/bank-integration/bank-integration.selector';
import { SettingsRow } from '../../../settings/components/settings-row/settings-row';
import { useBankIntegration } from '../../context/bank-integration.context';
import { useQuickImport } from '../../hook/use-quick-import.hook';
import { useBankIntegrationSyncsQuery } from '../../query/use-bank-integration-syncs.query';

const withWiseStatementImportService = createLazyServiceLoader(
    () => import('@budgie/sync'),
    ({ WiseStatementImportService }) => ({ service: WiseStatementImportService, layer: WiseStatementImportService.layer })
);

export const WiseStatementImportRow = () => {
    const { t } = useLingui();
    const { integration } = useBankIntegration();
    const syncs = useBankIntegrationSyncsQuery(integration.id);
    const { isLoading, handleQuickImport } = useQuickImport({
        mimeType: CSV_MIME_TYPES,
        source: ExternalSourceEnum.WISE,
        importHandler: uri => withWiseStatementImportService(service => service.importForIntegration(uri, integration.id))
    });

    const isHistoryReady = isNotEmptyArray(syncs) && !syncs.some(sync => sync.enabled && isInitialSyncIncomplete(sync));
    const subtitle = isHistoryReady ? t`Wise CSV export, one file per balance` : t`Available after the first sync finishes`;

    return (
        <GroupedListSection title={t`History`}>
            <LoadingContent isLoading={isLoading}>
                <SettingsRow
                    icon={UserIconNameEnum.FileSpreadsheet}
                    variant="primary"
                    title={t`Import older history`}
                    subtitle={subtitle}
                    testID={BankIntegrationSelector.ImportOlderHistoryButton}
                    {...(isHistoryReady && { onPress: handleQuickImport })}
                />
            </LoadingContent>
        </GroupedListSection>
    );
};
