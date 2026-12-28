import type { SyncLocalRowInterface } from '../interface/sync-local-row.interface';

export type SyncStoredRowType = readonly [tableName: string, row: SyncLocalRowInterface];
