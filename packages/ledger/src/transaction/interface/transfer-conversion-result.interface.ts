import type { TransactionEntryEntityInterface, TransactionTypeEnum } from '@budgie/contracts';

export interface TransferConversionResultInterface {
    readonly transactionId: number;
    readonly isExpense: boolean;
    readonly creditAccountId: number;
    readonly creditAmount: number;
    readonly debitAccountId: number;
    readonly debitAmount: number;
    readonly exchangeRate: number;
    readonly fromAccountId: number;
    readonly operatedAt: Date;
    readonly toAccountId: number;
    readonly transactionType: TransactionTypeEnum;
    readonly feeEntries: TransactionEntryEntityInterface[];
    readonly operation: Pick<TransactionEntryEntityInterface, 'externalId' | 'operationInstrumentId' | 'operationAmount'>;
}
