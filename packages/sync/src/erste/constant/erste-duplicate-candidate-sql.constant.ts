import { buildIsOwnRowSql } from '@budgie/contracts';

export const ERSTE_DUPLICATE_CANDIDATE_SQL = String.raw`
WITH erste_rows AS (SELECT tx.id AS transaction_id, tx.created_at, tx.operated_at, date(tx.operated_at, 'unixepoch') AS operated_day, tx.type AS transaction_type, tx.title, tx.comment, entry.account_id, entry.type AS entry_type, entry.amount FROM transactions tx INNER JOIN transaction_entries entry ON entry.transaction_id = tx.id AND entry.deleted_at IS NULL AND entry.original_transaction_id IS NULL WHERE ${buildIsOwnRowSql('tx')} AND tx.external_source = 'ERSTE' AND tx.deleted_at IS NULL AND tx.consolidation_parent_transaction_id IS NULL),
semantic_pairs AS (SELECT CASE WHEN newer.created_at > older.created_at THEN newer.transaction_id WHEN newer.created_at < older.created_at THEN older.transaction_id ELSE MAX(newer.transaction_id, older.transaction_id) END AS duplicateTransactionId FROM erste_rows older INNER JOIN erste_rows newer ON newer.transaction_id > older.transaction_id AND newer.account_id = older.account_id AND newer.transaction_type = older.transaction_type AND newer.entry_type = older.entry_type AND newer.operated_day = older.operated_day AND newer.amount = older.amount AND newer.title = older.title AND newer.comment = older.comment)
SELECT DISTINCT 'ERSTE' AS externalSource, duplicateTransactionId FROM semantic_pairs
`;
