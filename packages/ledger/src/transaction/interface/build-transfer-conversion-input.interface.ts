import type { TransactionWithEntriesEntityInterface } from '@budgie/contracts';

export interface BuildTransferConversionInputInterface {
    readonly transaction: TransactionWithEntriesEntityInterface;
    readonly sourceAccountId: number;
    readonly targetAccountId: number;
    readonly converted: { readonly amount: number; readonly exchangeRate: number };
    readonly customExchangeRate: number;
}
