import type { SyncOutboxCreateEntityInterface } from '@budgie/contracts';

export type SyncOutboxTransactionRowType = Pick<SyncOutboxCreateEntityInterface, 'syncZone' | 'syncId' | 'operation' | 'changedColumns'>;
