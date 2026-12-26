import type { SyncCellType } from '../type/sync-cell.type';

export interface SyncMergeParentSideInterface {
    readonly parent: SyncCellType;
    readonly isMarked: boolean;
}
