import type { InstrumentEntityInterface } from '../../instrument/entity/instrument-entity.interface';
import type { TransactionTypeEnum } from '../../transaction/enum/transaction-type.enum';

export interface SpendingTransactionInterface {
    readonly transactionId: number;
    readonly type: TransactionTypeEnum;
    readonly operatedAt: Date;
    readonly title: string;
    readonly categoryTitle: string | null;
    readonly amount: number;
    readonly baseAmount: number | null;
    readonly instrument: Pick<InstrumentEntityInterface, 'id' | 'code' | 'symbol' | 'type'>;
}
