import type { SyncCellType } from '../type/sync-cell.type';

export interface SyncEntrySetInputInterface {
    readonly base: readonly Readonly<Record<string, SyncCellType>>[] | null;
    readonly local: readonly Readonly<Record<string, SyncCellType>>[];
    readonly server: readonly Readonly<Record<string, SyncCellType>>[];
    readonly isPending: boolean;
    readonly isUploaded: boolean;
    readonly isMoved: boolean;
    readonly isSameIds: boolean;
    readonly isSameCurrency: boolean;
}
