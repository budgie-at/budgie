import type { CategorizeInboxKindEnum } from '../../categorize-inbox/enum/categorize-inbox-kind.enum';
import type { TransactionTypeEnum } from '@budgie/contracts';

export interface StatisticsDrillDownKeyInterface {
    readonly kind: CategorizeInboxKindEnum;
    readonly entityId: number;
    readonly type: TransactionTypeEnum.INCOME | TransactionTypeEnum.EXPENSE;
    readonly referenceMonthMs: number;
    readonly defaultInstrumentId: number;
}
