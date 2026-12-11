import type { SimilarTransactionStatsQueryInterface } from '@budgie/contracts';

export interface SimilarTransactionStatsKeyInterface extends Omit<SimilarTransactionStatsQueryInterface, 'operatedAt'> {
    readonly operatedAtMs: number;
}
