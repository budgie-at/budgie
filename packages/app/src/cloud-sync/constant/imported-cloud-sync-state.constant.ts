import { CloudSyncRestorePhaseEnum } from '@budgie/cloud-sync';

export const IMPORTED_CLOUD_SYNC_STATE = {
    stateSerialization: null,
    sharedStateSerialization: null,
    resolvedLineageId: null,
    restorePhase: CloudSyncRestorePhaseEnum.PENDING
} as const;
