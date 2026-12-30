import type { CloudSyncErrorReasonEnum } from '../enum/cloud-sync-error-reason.enum';
import type { CloudSyncStatusEnum } from '../enum/cloud-sync-status.enum';
import type { CloudSyncDiagnosticInterface } from './cloud-sync-diagnostic.interface';

export interface CloudSyncSessionInterface {
    readonly isEngineRunning: boolean;
    readonly isSharedEngineRunning: boolean;
    readonly isAwaitingMeta: boolean;
    readonly isReconciling: boolean;
    readonly isHouseholdReconciling: boolean;
    readonly isQuotaExceeded: boolean;
    readonly isFetching: boolean;
    readonly blocked: CloudSyncStatusEnum | null;
    readonly diagnostic: CloudSyncDiagnosticInterface | null;
    readonly errorReason: CloudSyncErrorReasonEnum;
    readonly lastSyncedAt: number | null;
    readonly fetchedRecordCount: number;
    readonly isInitialFetchComplete: boolean;
    readonly attemptZoneName: string | null;
    readonly isSwitchSaving: boolean;
    readonly isSwitchStopped: boolean;
}
