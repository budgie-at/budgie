import { TransactionTypeEnum } from '@budgie/contracts';

export interface UnpairedOwnCardTransferCandidateInterface {
    readonly transactionId: number;
    readonly transactionType: TransactionTypeEnum.INCOME | TransactionTypeEnum.EXPENSE;
    readonly transactionAmount: number;
    readonly counterpartAccountId: number;
    readonly supersededTransactionId: number | null;
}
