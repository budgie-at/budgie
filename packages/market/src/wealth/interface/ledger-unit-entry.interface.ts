import type { TransactionTypeEnum } from '@budgie/contracts';

export interface LedgerUnitEntryInterface {
    readonly entryId: number;
    readonly syncId: string | null;
    readonly accountId: number;
    readonly day: string;
    readonly createdAt: Date;
    readonly updatedAt: Date;
    readonly transactionType: TransactionTypeEnum;
    readonly amount: number;
    readonly baseInstrumentId: number | null;
    readonly baseAmount: number | null;
}
