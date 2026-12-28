import { CategorizeInboxActionTypeEnum } from '../enum/categorize-inbox-action-type.enum';

import type { CategorizeInboxStateInterface } from './categorize-inbox-state.interface';

export type CategorizeInboxActionInterface =
    | { readonly type: CategorizeInboxActionTypeEnum.EXCLUSION_TOGGLED; readonly transactionId: number }
    | {
          readonly type: CategorizeInboxActionTypeEnum.EXCLUSION_SET;
          readonly transactionIds: readonly number[];
          readonly isExcluded: boolean;
      }
    | { readonly type: CategorizeInboxActionTypeEnum.TRANSACTIONS_HIDDEN; readonly transactionIds: readonly number[] }
    | { readonly type: CategorizeInboxActionTypeEnum.TRANSACTIONS_SHOWN; readonly transactionIds: readonly number[] }
    | ({ readonly type: CategorizeInboxActionTypeEnum.ROWS_CHANGED } & Pick<
          CategorizeInboxStateInterface,
          'rows' | 'hidden' | 'excluded' | 'placed'
      >)
    | ({ readonly type: CategorizeInboxActionTypeEnum.SESSION_SYNCED } & Pick<CategorizeInboxStateInterface, 'session' | 'placed'>);
