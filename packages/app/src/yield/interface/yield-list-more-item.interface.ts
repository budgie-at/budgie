import type { TransactionListRowPositionEnum } from '../../transaction/enum/transaction-list-row-position.enum';
import type { YieldListItemKindEnum } from '../enum/yield-list-item-kind.enum';

export interface YieldListMoreItemInterface {
    readonly kind: YieldListItemKindEnum.MORE;
    readonly id: string;
    readonly count: number;
    readonly position: TransactionListRowPositionEnum.LAST | TransactionListRowPositionEnum.SINGLE;
}
