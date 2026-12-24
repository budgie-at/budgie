import type { CloudSyncErrorReasonEnum } from '../enum/cloud-sync-error-reason.enum';
import type { CloudSyncStatusEnum } from '../enum/cloud-sync-status.enum';
import type { CloudSyncDiagnosticInterface } from './cloud-sync-diagnostic.interface';

export interface CloudSyncStatusInterface {
    readonly status: CloudSyncStatusEnum;
    readonly lastSyncedAt: number | null;
    readonly fetchedRecordCount: number;
    readonly isInitialFetchComplete: boolean;
    readonly isQuotaExceeded: boolean;
    readonly diagnostic: CloudSyncDiagnosticInterface | null;
    readonly errorReason: CloudSyncErrorReasonEnum | null;
}
