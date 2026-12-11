import type { SyncRecordInterface } from '../../mapping/interface/sync-record.interface';
import type { SyncOutboxEntityInterface } from '@budgie/contracts';

export interface SyncPendingSaveDraftInterface {
    readonly kind: 'save';
    readonly row: SyncOutboxEntityInterface;
    readonly encodedRecords: readonly SyncRecordInterface[];
    readonly movedFrom: string | null;
}
