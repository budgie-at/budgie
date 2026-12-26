import { CategorySourceEnum, TransactionConsolidationTypeEnum, TransactionEntryTypeEnum, TransactionTypeEnum } from '@budgie/contracts';

import { isDefined } from '@rnw-community/shared';

import { buildIsHandEnteredTransferSql } from '../../utils/build-is-hand-entered-transfer-sql.util';

const buildIsFeeSql = (alias: string): string =>
    `(${alias}.type = '${TransactionEntryTypeEnum.FEE}' OR ${alias}.category_source = '${CategorySourceEnum.FEE}')`;

const buildIsNestedTypedFeeSql = (alias: string): string => `COALESCE((
                    SELECT MIN(${buildIsHandEnteredTransferSql('nested_member')})
                    FROM transaction_entries nested_fee INDEXED BY transaction_entries_refund_tx_idx
                    INNER JOIN transactions nested_member ON nested_member.id = nested_fee.original_transaction_id
                    WHERE nested_fee.transaction_id = ${alias}.original_transaction_id
                        AND nested_fee.original_transaction_id IS NOT NULL
                        AND nested_fee.account_id = ${alias}.account_id
                        AND nested_fee.deleted_at IS NULL
                        AND nested_fee.amount > 0
                        AND ${buildIsFeeSql('nested_fee')}
                ), 0)`;

const buildMovedTransferFeesCteSql = (canonicalTransactionId: number | null): string => `moved_fees AS (
        SELECT
            moved_entry.transaction_id AS transactionId,
            moved_entry.account_id AS accountId,
            moved_entry.category_id AS categoryId,
            moved_entry.category_source AS categorySource,
            moved_entry.mcc_category_id AS mccCategoryId,
            moved_entry.amount AS amount,
            moved_entry.exchange_rate AS exchangeRate,
            moved_entry.base_instrument_id AS baseInstrumentId,
            moved_entry.base_exchange_rate AS baseExchangeRate,
            moved_entry.base_amount AS baseAmount,
            moved_entry.id AS entryId,
            (${buildIsHandEnteredTransferSql('member')} OR ${buildIsNestedTypedFeeSql('moved_entry')})
                AND EXISTS (
                    SELECT 1
                    FROM transaction_entries bank_fee INDEXED BY transaction_entries_transaction_idx
                    INNER JOIN transactions bank_member ON
                        bank_member.id = bank_fee.original_transaction_id
                        AND (bank_member.external_source IS NOT NULL OR bank_member.consolidation_type IS NOT NULL)
                    WHERE bank_fee.transaction_id = canonical.id
                        AND bank_fee.account_id = moved_entry.account_id
                        AND bank_fee.deleted_at IS NULL
                        AND bank_fee.amount > 0
                        AND ${buildIsFeeSql('bank_fee')}
                        AND NOT ${buildIsNestedTypedFeeSql('bank_fee')}
                ) AS isReplaced
        FROM transactions canonical
        INNER JOIN transaction_entries moved_entry ON
            moved_entry.transaction_id = canonical.id
            AND moved_entry.original_transaction_id IS NOT NULL
            AND moved_entry.deleted_at IS NULL
            AND moved_entry.amount > 0
            AND (
                moved_entry.account_id IN (canonical.from_account_id, canonical.to_account_id)
                OR canonical.consolidation_type IN (
                    '${TransactionConsolidationTypeEnum.IBAN_BRIDGE_TRANSFER}',
                    '${TransactionConsolidationTypeEnum.IBAN_BRIDGE_CHAIN_TRANSFER}'
                )
            )
            AND ${buildIsFeeSql('moved_entry')}
        INNER JOIN transactions member ON member.id = moved_entry.original_transaction_id
        WHERE canonical.deleted_at IS NULL
            ${isDefined(canonicalTransactionId) ? `AND canonical.id = ${canonicalTransactionId}` : ''}
            AND canonical.type = '${TransactionTypeEnum.TRANSFER}'
            AND canonical.consolidation_parent_transaction_id IS NULL
            AND canonical.updated_by IS NULL
            AND canonical.consolidation_type IN (
                '${TransactionConsolidationTypeEnum.TRANSFER_PAIR}',
                '${TransactionConsolidationTypeEnum.SAME_BANK_HINTED_FEE_TRANSFER}',
                '${TransactionConsolidationTypeEnum.IBAN_BRIDGE_TRANSFER}',
                '${TransactionConsolidationTypeEnum.IBAN_BRIDGE_CHAIN_TRANSFER}',
                '${TransactionConsolidationTypeEnum.ATM_CASH_WITHDRAWAL}',
                '${TransactionConsolidationTypeEnum.P2P_FIAT_TRANSFER}'
            )
    )`;

export const buildReplacedTransferFeeEntriesSql = (canonicalTransactionId: number | null): string => `
    WITH ${buildMovedTransferFeesCteSql(canonicalTransactionId)},
    fee_totals AS (
        SELECT transactionId, accountId, amount, SUM(NOT isReplaced) AS keptCount
        FROM moved_fees
        GROUP BY transactionId, accountId, amount
        HAVING MAX(isReplaced) = 1
    ),
    ranked_live_fees AS (
        SELECT
            live_fee.id AS id,
            live_fee.transaction_id AS transactionId,
            fee_totals.keptCount AS keptCount,
            ROW_NUMBER() OVER (
                PARTITION BY live_fee.transaction_id, live_fee.account_id, live_fee.amount
                ORDER BY live_fee.id
            ) AS feeRank
        FROM fee_totals
        CROSS JOIN transaction_entries live_fee INDEXED BY transaction_entries_transaction_idx ON
            live_fee.transaction_id = fee_totals.transactionId
            AND live_fee.account_id = fee_totals.accountId
            AND live_fee.amount = fee_totals.amount
            AND live_fee.original_transaction_id IS NULL
            AND live_fee.deleted_at IS NULL
            AND ${buildIsFeeSql('live_fee')}
    )
    SELECT id, transactionId FROM ranked_live_fees WHERE feeRank > keptCount
`;

export const MISSING_TRANSFER_FEE_ENTRIES_SQL = `
    WITH ${buildMovedTransferFeesCteSql(null)},
    ranked_moved_fees AS (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY transactionId, accountId, amount ORDER BY entryId) AS feeRank
        FROM moved_fees
        WHERE NOT isReplaced
    ),
    live_fee_counts AS (
        SELECT
            live_fee.transaction_id AS transactionId,
            live_fee.account_id AS accountId,
            live_fee.amount AS amount,
            COUNT(*) AS liveCount
        FROM transaction_entries live_fee
        WHERE live_fee.original_transaction_id IS NULL
            AND live_fee.deleted_at IS NULL
            AND ${buildIsFeeSql('live_fee')}
            AND live_fee.amount > 0
            AND live_fee.transaction_id IN (SELECT DISTINCT transactionId FROM ranked_moved_fees)
        GROUP BY live_fee.transaction_id, live_fee.account_id, live_fee.amount
    )
    SELECT
        moved.transactionId AS transactionId,
        moved.accountId AS accountId,
        moved.categoryId AS categoryId,
        moved.categorySource AS categorySource,
        moved.mccCategoryId AS mccCategoryId,
        moved.amount AS amount,
        moved.exchangeRate AS exchangeRate,
        moved.baseInstrumentId AS baseInstrumentId,
        moved.baseExchangeRate AS baseExchangeRate,
        moved.baseAmount AS baseAmount
    FROM ranked_moved_fees moved
    LEFT JOIN live_fee_counts live ON
        live.transactionId = moved.transactionId
        AND live.accountId = moved.accountId
        AND live.amount = moved.amount
    WHERE moved.feeRank > COALESCE(live.liveCount, 0)
`;
