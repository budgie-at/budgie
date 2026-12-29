import type { SyncOutboxCreateEntityInterface } from '@budgie/contracts';

export type SyncOutboxTransactionRowType = Pick<SyncOutboxCreateEntityInterface, 'syncZone' | 'syncId'> & {
    readonly changedColumns?: readonly string[];
    readonly movedFrom?: string;
};
