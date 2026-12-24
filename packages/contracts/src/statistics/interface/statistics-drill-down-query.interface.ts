import type { TransactionTypeEnum } from '../../transaction/enum/transaction-type.enum';
import type { TransactionFilterInterface } from '../../transaction/interface/transaction-filter.interface';
import type { StatisticsDrillDownKindEnum } from '../enum/statistics-drill-down-kind.enum';

export interface StatisticsDrillDownQueryInterface {
    readonly kind: StatisticsDrillDownKindEnum;
    readonly entityId: number;
    readonly type: TransactionTypeEnum.INCOME | TransactionTypeEnum.EXPENSE;
    readonly filters: TransactionFilterInterface;
    readonly defaultInstrumentId: number;
}
