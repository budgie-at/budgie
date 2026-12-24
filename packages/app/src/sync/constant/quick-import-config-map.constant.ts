import { ExternalSourceEnum } from '@budgie/contracts';

import { QuickImportConfigInterface } from '../interface/quick-import-config.interface';
import { withErsteSyncService } from '../utils/with-erste-sync-service.util';
import { withPrivatbankSyncService } from '../utils/with-privatbank-sync-service.util';

import { PDF_MIME_TYPE } from './pdf-mime-type.constant';
import { STATEMENT_IMPORT_PROVIDERS } from './statement-import-providers.constant';
import { XLSX_MIME_TYPE } from './xlsx-mime-type.constant';

export const quickImportConfigMap: Record<(typeof STATEMENT_IMPORT_PROVIDERS)[number], QuickImportConfigInterface> &
    Partial<Record<ExternalSourceEnum, QuickImportConfigInterface>> = {
    [ExternalSourceEnum.PRIVATBANK]: {
        source: ExternalSourceEnum.PRIVATBANK,
        mimeType: XLSX_MIME_TYPE,
        importHandler: uri => withPrivatbankSyncService(privatbankSyncService => privatbankSyncService.quickImport(uri))
    },
    [ExternalSourceEnum.ERSTE]: {
        source: ExternalSourceEnum.ERSTE,
        mimeType: PDF_MIME_TYPE,
        importHandler: uri => withErsteSyncService(ersteSyncService => ersteSyncService.quickImport(uri))
    }
};
