import { TransactionConsolidationTypeEnum } from '../enum/transaction-consolidation-type.enum';

const RETYPED_TRANSFER_CUTOFF_DATE = '2026-09-01';

const PAIR = TransactionConsolidationTypeEnum.TRANSFER_PAIR;

export const RETYPED_TRANSFER_SQL = `SELECT t.id FROM transactions t WHERE t.id = ? AND t.created_at < unixepoch('${RETYPED_TRANSFER_CUTOFF_DATE}')
    AND t.consolidation_type IN ('${PAIR}', '${TransactionConsolidationTypeEnum.IBAN_BRIDGE_CHAIN_TRANSFER}')
    AND NOT EXISTS (SELECT 1 FROM transaction_entries e WHERE e.transaction_id = t.id AND e.original_transaction_id IS NOT NULL
        AND e.type = 'CREDIT' AND (t.consolidation_type = '${PAIR}' OR e.account_id = t.from_account_id))
    AND NOT EXISTS (SELECT 1 FROM sync_record home, json_each(COALESCE(json_extract(home.payload, '$.encryptedFields.entries'), '[]')) copy
        INNER JOIN accounts a ON a.id = t.from_account_id
        WHERE home.sync_id IN (t.sync_id, (SELECT json_extract(r.payload, '$.encryptedFields.linkId') FROM sync_record r
                WHERE r.sync_zone = t.sync_zone AND r.sync_id = t.sync_id))
            AND json_extract(copy.value, '$.originalTransactionSyncId') IS NOT NULL AND json_extract(copy.value, '$.type') = 'CREDIT'
            AND (t.consolidation_type = '${PAIR}' OR a.sync_id = json_extract(copy.value, '$.accountSyncId')))`;
