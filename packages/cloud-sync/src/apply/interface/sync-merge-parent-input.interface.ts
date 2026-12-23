import type { SyncMergeParentSideInterface } from './sync-merge-parent-side.interface';

export interface SyncMergeParentInputInterface {
    readonly base: SyncMergeParentSideInterface;
    readonly local: SyncMergeParentSideInterface;
    readonly server: SyncMergeParentSideInterface;
    readonly isLocalChanged: boolean;
    readonly isLocalUndone: boolean;
    readonly isDeleted: boolean;
}
