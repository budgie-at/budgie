import { PRIVATBANK_STATEMENT_TIME_ID_SINCE, buildIsOwnRowSql } from '@budgie/contracts';

const SAME_IMPORT_MAX_SECONDS = 600;

const buildEntryMatchKeySql = (transaction: string, entry: string): string =>
    `${entry}.account_id || '|' || ${entry}.type || '|' || ${entry}.amount || '|' || REPLACE(${transaction}.type, 'DEBT', 'EXPENSE') || '|' || date(${transaction}.operated_at, 'unixepoch') || '|' || ${transaction}.title`;

export const PRIVATBANK_DUPLICATE_CANDIDATE_SQL = String.raw`
WITH payments AS (
    SELECT tx.id, tx.created_at, tx.created_at AS imported_at, tx.import_fingerprint, tx.operated_at, 0 AS is_merged, ${buildEntryMatchKeySql('tx', 'entry')} AS match_key
    FROM transactions tx
    INNER JOIN transaction_entries entry ON entry.transaction_id = tx.id AND entry.deleted_at IS NULL AND entry.original_transaction_id IS NULL AND entry.type <> 'FEE'
    WHERE ${buildIsOwnRowSql('tx')} AND tx.external_source = 'PRIVATBANK' AND tx.deleted_at IS NULL AND tx.consolidation_parent_transaction_id IS NULL
    UNION ALL
    SELECT source.id, source.created_at, source.created_at, source.import_fingerprint, source.operated_at, 1, ${buildEntryMatchKeySql('source', 'moved')}
    FROM transactions source
    INNER JOIN transaction_entries moved ON moved.original_transaction_id = source.id AND moved.deleted_at IS NULL AND moved.type <> 'FEE'
    WHERE ${buildIsOwnRowSql('source')} AND source.external_source = 'PRIVATBANK' AND source.deleted_at IS NULL AND source.consolidation_parent_transaction_id IS NOT NULL
    UNION ALL
    SELECT tx.id, tx.created_at, MIN(source.created_at), MAX(source.import_fingerprint), tx.operated_at, 0, 'TRANSFER_PAIR|' || debit.account_id || '|' || credit.account_id || '|' || debit.amount || '|' || credit.amount || '|' || date(tx.operated_at, 'unixepoch') || '|' || tx.title
    FROM transactions tx
    INNER JOIN transaction_entries debit ON debit.transaction_id = tx.id AND debit.deleted_at IS NULL AND debit.original_transaction_id IS NULL AND debit.type = 'DEBIT'
    INNER JOIN transaction_entries credit ON credit.transaction_id = tx.id AND credit.deleted_at IS NULL AND credit.original_transaction_id IS NULL AND credit.type = 'CREDIT'
    INNER JOIN transaction_entries moved ON moved.transaction_id = tx.id AND moved.deleted_at IS NULL
    INNER JOIN transactions source ON source.id = moved.original_transaction_id AND source.external_source = 'PRIVATBANK'
    WHERE ${buildIsOwnRowSql('tx')} AND tx.deleted_at IS NULL AND tx.consolidation_parent_transaction_id IS NULL AND tx.consolidation_type IN ('TRANSFER_PAIR', 'SAME_BANK_HINTED_FEE_TRANSFER')
    GROUP BY debit.id, credit.id
),
matches AS (
    SELECT payment.id, payment.match_key, other.id AS other_id, payment.operated_at, other.operated_at AS other_operated_at, payment.operated_at <> other.operated_at AS is_hour_apart,
        payment.is_merged = 0 AND (other.is_merged = 1 OR (payment.created_at, payment.id) > (other.created_at, other.id)) AS is_removable
    FROM payments payment
    INNER JOIN payments other ON other.match_key = payment.match_key AND other.id <> payment.id
    WHERE payment.operated_at = other.operated_at OR (
        ABS(payment.operated_at - other.operated_at) BETWEEN 3590 AND 3610
        AND MIN(payment.imported_at, other.imported_at) < unixepoch('${PRIVATBANK_STATEMENT_TIME_ID_SINCE}')
        AND ABS(payment.imported_at - other.imported_at) > ${SAME_IMPORT_MAX_SECONDS}
        AND (payment.import_fingerprint IS NULL OR other.import_fingerprint IS NULL)
    )
),
timed_matches AS (
    SELECT id, is_hour_apart, is_removable,
        MIN(other_operated_at) OVER same_payment = MAX(other_operated_at) OVER same_payment AS has_one_other_time,
        MIN(operated_at) OVER same_other = MAX(operated_at) OVER same_other AS has_one_time
    FROM matches
    WINDOW same_payment AS (PARTITION BY id, match_key, is_hour_apart), same_other AS (PARTITION BY other_id, match_key, is_hour_apart)
)
SELECT DISTINCT 'PRIVATBANK' AS externalSource, id AS duplicateTransactionId
FROM timed_matches
WHERE is_removable AND (NOT is_hour_apart OR (has_one_other_time AND has_one_time))
`;
