import type { TransactionEntityInterface } from '@budgie/contracts';

export interface SyncMergeStateInterface extends Pick<TransactionEntityInterface, 'consolidationType' | 'externalId' | 'externalSource'> {
    readonly id: number;
    readonly syncId: string;
    readonly syncZone: string;
    readonly parentId: number | null;
    readonly deletedAt: number | null;
    readonly sourceCount: number;
    readonly isRecordUnmerged: number;
}
