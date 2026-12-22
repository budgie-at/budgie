import type { SyncCellType } from '../type/sync-cell.type';
import type { SyncMergeSourceInterface } from './sync-merge-source.interface';

export interface SyncMergeParentContextInterface {
    readonly base: Readonly<Record<string, SyncCellType>> | null;
    readonly local: Readonly<Record<string, SyncCellType>>;
    readonly server: Readonly<Record<string, SyncCellType>>;
    readonly isLocalChanged: boolean;
    readonly isMergeLost: boolean;
    readonly isMergeNamed: boolean;
    readonly source: SyncMergeSourceInterface | null;
}
