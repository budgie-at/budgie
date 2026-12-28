import type { SyncCellType } from '../type/sync-cell.type';

export interface SyncPlainEditRowInterface {
    readonly tableName: string;
    readonly localId: number;
    readonly isChanged: boolean;
    readonly columns: Readonly<Record<string, SyncCellType>>;
}
