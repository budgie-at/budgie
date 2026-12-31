import type { CloudSyncRestorePhaseEnum } from '../enum/cloud-sync-restore-phase.enum';

export interface CloudSyncStateInterface {
    readonly boundUserRecordName: string | null;
    readonly stateSerialization: string | null;
    readonly sharedStateSerialization: string | null;
    readonly resolvedLineageId: string | null;
    readonly restorePhase: CloudSyncRestorePhaseEnum;
    readonly isHouseholdCleanupPending: boolean;
    readonly householdOwnerDisplayName: string | null;
    readonly isSwitchCopyKept?: boolean;
}
