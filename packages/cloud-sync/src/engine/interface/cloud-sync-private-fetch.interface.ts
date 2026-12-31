import type { SyncApplyResultInterface } from '../../apply/interface/sync-apply-result.interface';

export interface CloudSyncPrivateFetchInterface {
    readonly isRunning: boolean;
    readonly automation: SyncApplyResultInterface | null;
    readonly stateSerialization: string | null;
}
