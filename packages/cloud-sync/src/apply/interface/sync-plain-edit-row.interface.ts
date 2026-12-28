import type { SyncCellType } from '../type/sync-cell.type';
import type { SyncLocalRowInterface } from './sync-local-row.interface';

export interface SyncPlainEditRowInterface {
    readonly tableName: string;
    readonly expected: SyncLocalRowInterface;
    readonly isChanged: boolean;
    readonly columns: Readonly<Record<string, SyncCellType>>;
}
