import { type SQL, sql } from 'drizzle-orm';

import { InstrumentTypeEnum } from '../../instrument/enum/instrument-type.enum';
import { TransactionEntryTypeEnum } from '../../transaction-entry/enum/transaction-entry-type.enum';
import { TransactionTypeEnum } from '../../transaction/enum/transaction-type.enum';

const SECURITY_TYPES_SQL = sql.raw(
    [InstrumentTypeEnum.FUND, InstrumentTypeEnum.EQUITY, InstrumentTypeEnum.ETF].map(type => `'${type}'`).join(', ')
);

const SIGNED_AMOUNT_SQL = sql.raw(
    `CASE entry.type WHEN '${TransactionEntryTypeEnum.DEBIT}' THEN entry.amount WHEN '${TransactionEntryTypeEnum.CREDIT}' THEN -entry.amount WHEN '${TransactionEntryTypeEnum.FEE}' THEN -entry.amount ELSE 0 END`
);

const IS_ADJUSTMENT_SQL = sql.raw(`transaction_row.type = '${TransactionTypeEnum.ADJUSTMENT}'`);

export const buildCashSaleCoverageSql = (cashAccountId: number) => sql`(
    WITH security_accounts AS (
        SELECT DISTINCT security_leg.account_id AS account_id
        FROM transaction_entries security_leg
        INNER JOIN accounts security_account ON security_account.id = security_leg.account_id
        INNER JOIN instruments security_instrument ON security_instrument.id = security_account.instrument_id
        WHERE security_leg.transaction_id IN (
            SELECT cash_leg.transaction_id FROM transaction_entries cash_leg
            WHERE cash_leg.account_id = ${cashAccountId} AND cash_leg.deleted_at IS NULL
          )
          AND (security_leg.deleted_at IS NULL OR security_leg.deleted_at >= security_account.deleted_at)
          AND security_leg.type = ${TransactionEntryTypeEnum.CREDIT}
          AND security_instrument.type IN (${SECURITY_TYPES_SQL})
    ), holding_entries AS (
        SELECT entry.account_id AS account_id,
            transaction_row.id AS transaction_id,
            transaction_row.sync_id AS sync_id,
            transaction_row.operated_at AS operated_at,
            ${IS_ADJUSTMENT_SQL} AS is_adjustment,
            entry.type = ${TransactionEntryTypeEnum.CREDIT} AS is_credit,
            ${SIGNED_AMOUNT_SQL} AS amount
        FROM transaction_entries entry
        INNER JOIN transactions transaction_row ON transaction_row.id = entry.transaction_id
        INNER JOIN accounts holding_account ON holding_account.id = entry.account_id
        WHERE entry.account_id IN (SELECT account_id FROM security_accounts)
          AND (entry.deleted_at IS NULL OR entry.deleted_at >= holding_account.deleted_at)
          AND entry.original_transaction_id IS NULL
          AND (transaction_row.deleted_at IS NULL OR (${IS_ADJUSTMENT_SQL} AND transaction_row.deleted_at >= holding_account.deleted_at))
          AND transaction_row.consolidation_parent_transaction_id IS NULL
    ), second_totals AS (
        SELECT account_id,
            operated_at,
            SUM(amount) AS total,
            SUM(CASE WHEN is_adjustment THEN amount ELSE 0 END) AS adjustment
        FROM holding_entries
        GROUP BY account_id, operated_at
    ), opening_holdings AS (
        SELECT account_id,
            operated_at,
            COALESCE(SUM(total) OVER (PARTITION BY account_id ORDER BY operated_at ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) + adjustment AS opening
        FROM second_totals
    ), sales AS (
        SELECT account_id,
            operated_at,
            transaction_id,
            sync_id,
            -SUM(amount) AS quantity
        FROM holding_entries
        WHERE is_credit AND NOT is_adjustment
        GROUP BY account_id, operated_at, transaction_id
    ), cumulative_sales AS (
        SELECT account_id,
            operated_at,
            transaction_id,
            SUM(quantity) OVER (PARTITION BY account_id, operated_at ORDER BY quantity, sync_id, transaction_id ROWS UNBOUNDED PRECEDING) AS sold
        FROM sales
    )
    SELECT cumulative_sales.transaction_id AS transaction_id,
        MAX(cumulative_sales.sold > opening_holdings.opening) AS is_uncovered
    FROM cumulative_sales
    INNER JOIN opening_holdings
        ON opening_holdings.account_id = cumulative_sales.account_id AND opening_holdings.operated_at = cumulative_sales.operated_at
    GROUP BY cumulative_sales.transaction_id
) AS cash_sale_coverage`;

export const buildCashMovementRankSql = (movementAmountSql: SQL) => sql<number>`CASE
    WHEN ${movementAmountSql} <= 0 THEN 1
    WHEN COALESCE(cash_sale_coverage.is_uncovered, 0) = 1 THEN 2
    ELSE 0
END`;
