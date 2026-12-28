import { isDefined } from '@rnw-community/shared';

import type { ScopedSqlType } from '../type/scoped-sql.type';

export const scopedLiveEntryIndexSql: ScopedSqlType = scope =>
    isDefined(scope) ? ' INDEXED BY transaction_entries_live_transaction_account_amount_idx' : '';
