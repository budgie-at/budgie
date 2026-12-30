import type { TransactionEntityInterface } from '@budgie/contracts';

export interface SyncMergeLinkRowInterface extends Pick<TransactionEntityInterface, 'consolidationType' | 'externalId' | 'externalSource'> {
    readonly source: string;
    readonly parent: string;
    readonly parentId: number;
}
