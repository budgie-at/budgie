import type { TransactionListRowPositionEnum } from '../../transaction/enum/transaction-list-row-position.enum';
import type { CategorizeInboxPaymentItemKindEnum } from '../enum/categorize-inbox-payment-item-kind.enum';
import type { CategorizeInboxMonthGroupInterface } from './categorize-inbox-month-group.interface';
import type { CategorizeInboxRowInterface } from '@budgie/categorization';

export type CategorizeInboxPaymentListItemType =
    | {
          readonly kind: CategorizeInboxPaymentItemKindEnum.MONTH_HEADER;
          readonly key: string;
          readonly group: CategorizeInboxMonthGroupInterface;
          readonly position: TransactionListRowPositionEnum;
      }
    | {
          readonly kind: CategorizeInboxPaymentItemKindEnum.ROW;
          readonly key: string;
          readonly row: CategorizeInboxRowInterface;
          readonly position: TransactionListRowPositionEnum;
      };
