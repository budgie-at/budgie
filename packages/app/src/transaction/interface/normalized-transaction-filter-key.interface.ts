import type { TransactionTypeEnum } from '@budgie/contracts';

export interface NormalizedTransactionFilterKeyInterface {
    readonly types: readonly TransactionTypeEnum[] | null;
    readonly dateFromMs: number | null;
    readonly dateToMs: number | null;
    readonly amountFrom: number | null;
    readonly amountTo: number | null;
    readonly categoryIds: readonly number[] | null;
    readonly accountIds: readonly number[] | null;
    readonly tagIds: readonly number[] | null;
}
