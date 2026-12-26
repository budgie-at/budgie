import { CategorySourceEnum, TransactionEntryTypeEnum, TransactionTypeEnum } from '@budgie/contracts';

import { EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS } from '../../../shared/constant/existing-transfer-duplicate-time-window.constant';
import { TRANSFER_MCC_GROUP_ID } from '../../../shared/constant/transfer-mcc-group-id.constant';
import { buildIsBankRowSql } from '../../utils/build-is-bank-row-sql.util';

import { EXISTING_TRANSFER_EXACT_INCOME_PAIRS_SQL } from './transfer-pair-existing-transfer-exact-income-sql.factory';
import { IS_REFUND_INCOME_SQL } from './transfer-pair-existing-transfer-income-guard-sql.factory';

const FIRST_TRANSFER_DATE = '2027-02-01';
const IMPORT_DURATION_LIMIT_SECONDS = 10;

const IS_UNTOUCHED_BANK_TRANSFER_INCOME_SQL = `${buildIsBankRowSql('income_tx')}
                    AND income_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID}
                    AND NOT ${IS_REFUND_INCOME_SQL}
                    AND COALESCE(
                        NULLIF(income_entry.to_iban, '') = NULLIF(source_account.iban, ''),
                        NOT EXISTS (SELECT 1 FROM accounts known_account WHERE known_account.iban = NULLIF(income_entry.to_iban, ''))
                    )
                    AND (income_entry.category_id IS NULL OR income_entry.category_source IN ('${CategorySourceEnum.AI}', '${CategorySourceEnum.MCC_DEFAULT}'))
                    AND income_tx.updated_by IS NULL
                    AND ABS(income_entry.created_at - income_tx.created_at) <= ${IMPORT_DURATION_LIMIT_SECONDS}
                    AND income_tx.refund_auto_pair_disabled = 0
                    AND income_tx.yield_kind IS NULL
                    AND NOT EXISTS (SELECT 1 FROM transaction_rejected_groups WHERE transaction_id IN (income_tx.id, existing_transfer.id))
                    AND NOT EXISTS (SELECT 1 FROM debt_events WHERE transaction_id = income_tx.id AND deleted_at IS NULL)
                    AND NOT EXISTS (
                        SELECT 1
                        FROM recurring_series_transaction
                        WHERE transaction_id = income_tx.id
                            AND is_excluded = 0
                            AND deleted_at IS NULL
                    )`;

const IS_NEARBY_SQL = `nearby.to_account_id = income_entry.account_id
                            AND nearby.operated_at BETWEEN existing_transfer.operated_at - ${EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS}
                                AND existing_transfer.operated_at + ${EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS}
                            AND (nearby.external_source IS NOT income_tx.external_source OR nearby.external_id IS NOT income_tx.external_id)`;

const IS_TRANSFER_FROM_BANK_EXPENSE_SQL = `nearby.type = '${TransactionTypeEnum.TRANSFER}'
                                AND CASE
                                    WHEN nearby.external_source IS NULL
                                        THEN COALESCE(nearby.consolidation_parent_transaction_id, nearby.consolidation_type) IS NOT NULL
                                    ELSE nearby.consolidation_parent_transaction_id IS NULL AND ${buildIsBankRowSql('nearby')}
                                END
                                AND NOT EXISTS (
                                    SELECT 1
                                    FROM transaction_entries bank_entry INDEXED BY transaction_entries_transaction_idx
                                    WHERE bank_entry.transaction_id = nearby.id
                                        AND bank_entry.type = '${TransactionEntryTypeEnum.DEBIT}'
                                        AND bank_entry.external_id IS NOT NULL
                                )`;

export const EXISTING_TRANSFER_LEFTOVER_INCOME_PAIRS_SQL = `
                WITH deleted_transactions AS MATERIALIZED (
                    SELECT to_account_id, operated_at, external_source, external_id
                    FROM transactions
                    WHERE deleted_at IS NOT NULL
                        AND to_account_id IS NOT NULL
                )
                ${EXISTING_TRANSFER_EXACT_INCOME_PAIRS_SQL(null)}
                    AND existing_transfer.operated_at >= unixepoch('${FIRST_TRANSFER_DATE}')
                    AND existing_transfer.consolidation_type IS NULL
                    AND ${IS_UNTOUCHED_BANK_TRANSFER_INCOME_SQL}
                    AND NOT EXISTS (
                        SELECT 1
                        FROM transactions nearby INDEXED BY transactions_operated_at_idx
                        WHERE nearby.deleted_at IS NULL
                            AND ${IS_NEARBY_SQL}
                            AND NOT (
                                ${IS_TRANSFER_FROM_BANK_EXPENSE_SQL}
                            )
                    )
                    AND NOT EXISTS (
                        SELECT 1
                        FROM deleted_transactions nearby
                        WHERE ${IS_NEARBY_SQL}
                    )
                ORDER BY timeDiff, duplicateTransactionId, existingTransferId
`;
