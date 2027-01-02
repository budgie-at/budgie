import type { SyncRowInterface } from '../../mapping/interface/sync-row.interface';

export const findOwnEntries = (rows: readonly SyncRowInterface[]): SyncRowInterface[] =>
    rows.filter(row => row.tableName === 'transaction_entries' && !row.references.some(({ column }) => column === 'originalTransactionId'));
