import { type SQL, sql } from 'drizzle-orm';

import { InstrumentTypeEnum } from '../../instrument/enum/instrument-type.enum';
import { TransactionEntryTypeEnum } from '../../transaction-entry/enum/transaction-entry-type.enum';

const SIGNED_PRIOR_AMOUNT_SQL = sql.raw(
    `CASE prior_entry.type WHEN '${TransactionEntryTypeEnum.DEBIT}' THEN prior_entry.amount WHEN '${TransactionEntryTypeEnum.CREDIT}' THEN -prior_entry.amount WHEN '${TransactionEntryTypeEnum.FEE}' THEN -prior_entry.amount ELSE 0 END`
);

const SECURITY_TYPES_SQL = sql.raw(
    [InstrumentTypeEnum.FUND, InstrumentTypeEnum.EQUITY, InstrumentTypeEnum.ETF].map(type => `'${type}'`).join(', ')
);

export const buildCashMovementRankSql = (movementAmountSql: SQL) => sql<number>`CASE
    WHEN ${movementAmountSql} <= 0 THEN 1
    WHEN EXISTS (
        SELECT 1
        FROM transaction_entries security_leg
        INNER JOIN accounts security_account ON security_account.id = security_leg.account_id
        INNER JOIN instruments security_instrument ON security_instrument.id = security_account.instrument_id
        WHERE security_leg.transaction_id = transactions.id
          AND security_leg.deleted_at IS NULL
          AND security_leg.type = ${TransactionEntryTypeEnum.CREDIT}
          AND security_instrument.type IN (${SECURITY_TYPES_SQL})
          AND (
            SELECT COALESCE(SUM(${SIGNED_PRIOR_AMOUNT_SQL}), 0)
            FROM transaction_entries prior_entry
            INNER JOIN transactions prior_transaction ON prior_transaction.id = prior_entry.transaction_id
            WHERE prior_entry.account_id = security_leg.account_id
              AND prior_entry.deleted_at IS NULL
              AND prior_transaction.deleted_at IS NULL
              AND prior_transaction.operated_at < transactions.operated_at
          ) < security_leg.amount
    ) THEN 2
    ELSE 0
END`;
