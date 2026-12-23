export interface SyncMergeSourceInterface {
    readonly syncId: string;
    readonly parentId: number | null;
    readonly isGone: number;
    readonly isUndone: number;
    readonly isEntriesPending: number;
    readonly isAccountPending: number;
    readonly recordParent: string | null;
}
