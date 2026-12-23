import {
    BANK_EXTERNAL_SOURCES,
    buildNotSeparatedFromMembersSql,
    CategorySourceEnum,
    TransactionConsolidationTypeEnum,
    TransactionEntryKindEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum
} from '@budgie/contracts';

import { TRANSFER_MCC_GROUP_ID } from '../../../shared/constant/transfer-mcc-group-id.constant';
import { operatedAtScopeSql } from '../../utils/operated-at-scope-sql.util';
import { scopedSql } from '../../utils/scoped-sql.util';

const MANUAL_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS = 2 * 60 * 60;

const buildPrimaryLegSql = (alias: string, transactionAlias: string, type: TransactionEntryTypeEnum): string => `
                    ${alias}.transaction_id = ${transactionAlias}.id
                    AND ${alias}.deleted_at IS NULL
                    AND ${alias}.original_transaction_id IS NULL
                    AND ${alias}.type = '${type}'
                    AND ${alias}.kind = '${TransactionEntryKindEnum.PRIMARY}'
                    AND ${alias}.amount > 0`;

const buildIsBankRowSql = (alias: string): string =>
    `(${alias}.external_source IN (${BANK_EXTERNAL_SOURCES.map(source => `'${source}'`).join(', ')}) AND COALESCE(${alias}.external_id, '') != '')`;

const buildIsFeeSql = (alias: string): string =>
    `(${alias}.type = '${TransactionEntryTypeEnum.FEE}' OR ${alias}.category_source = '${CategorySourceEnum.FEE}')`;

const ACCEPTED_DUPLICATE_TYPE_SQL = `(
                        WITH RECURSIVE members(id) AS (
                            VALUES (existing_transfer.id)
                            UNION
                            SELECT moved.original_transaction_id
                            FROM members
                            CROSS JOIN transaction_entries moved INDEXED BY transaction_entries_refund_tx_idx ON
                                moved.transaction_id = members.id AND moved.deleted_at IS NULL AND moved.original_transaction_id IS NOT NULL
                        )
                        SELECT CASE
                            WHEN SUM(member.type = '${TransactionTypeEnum.TRANSFER}' AND member.external_source IS NULL) = 1
                                AND SUM(member.type = '${TransactionTypeEnum.EXPENSE}' OR (member.type = '${TransactionTypeEnum.TRANSFER}' AND member.external_source IS NOT NULL)) = 0
                            THEN '${TransactionTypeEnum.EXPENSE}'
                            WHEN MIN(member.type != '${TransactionTypeEnum.TRANSFER}' AND ${buildIsBankRowSql('member')}) = 1
                            THEN '${TransactionTypeEnum.TRANSFER}'
                        END
                        FROM members
                        CROSS JOIN transactions member ON member.id = members.id
                        WHERE member.type != '${TransactionTypeEnum.TRANSFER}' OR member.consolidation_type IS NULL
                    )`;

export const MANUAL_TRANSFER_DUPLICATE_CANDIDATES_SQL = scopedSql`
            WITH candidate_rows AS (
                SELECT
                    existing_transfer.id as existingTransferId,
                    existing_transfer.title as existingTransferTitle,
                    duplicate_tx.id as duplicateTransactionId,
                    duplicate_tx.title as duplicateTransactionTitle,
                    source_entry.account_id as sourceAccountId,
                    target_entry.account_id as targetAccountId,
                    source_entry.amount as sourceAmount,
                    target_entry.amount as amount,
                    source_entry.amount * 1.0 / target_entry.amount as exchangeRate,
                    ABS(duplicate_tx.operated_at - existing_transfer.operated_at) as timeDiff
                FROM transactions existing_transfer INDEXED BY transactions_visible_type_operated_idx
                INNER JOIN transaction_entries source_entry INDEXED BY transaction_entries_live_transaction_account_amount_idx ON
                    ${buildPrimaryLegSql('source_entry', 'existing_transfer', TransactionEntryTypeEnum.CREDIT)}
                    AND source_entry.account_id = existing_transfer.from_account_id
                INNER JOIN transaction_entries target_entry INDEXED BY transaction_entries_live_transaction_account_amount_idx ON
                    ${buildPrimaryLegSql('target_entry', 'existing_transfer', TransactionEntryTypeEnum.DEBIT)}
                    AND target_entry.account_id = existing_transfer.to_account_id
                CROSS JOIN transactions duplicate_tx INDEXED BY transactions_visible_type_operated_idx ON
                    duplicate_tx.type IN ('${TransactionTypeEnum.EXPENSE}', '${TransactionTypeEnum.TRANSFER}')
                    AND duplicate_tx.deleted_at IS NULL
                    AND duplicate_tx.consolidation_parent_transaction_id IS NULL
                    AND duplicate_tx.operated_at BETWEEN existing_transfer.operated_at - ${MANUAL_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS}
                        AND existing_transfer.operated_at + ${MANUAL_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS}
                    ${operatedAtScopeSql('duplicate_tx.operated_at')}
                INNER JOIN transaction_entries duplicate_entry INDEXED BY transaction_entries_live_transaction_account_amount_idx ON
                    ${buildPrimaryLegSql('duplicate_entry', 'duplicate_tx', TransactionEntryTypeEnum.CREDIT)}
                    AND duplicate_entry.account_id = source_entry.account_id
                    AND duplicate_entry.amount = source_entry.amount
                WHERE existing_transfer.type = '${TransactionTypeEnum.TRANSFER}'
                    AND existing_transfer.deleted_at IS NULL
                    AND existing_transfer.consolidation_parent_transaction_id IS NULL
                    AND existing_transfer.updated_by IS NULL
                    AND (
                        existing_transfer.consolidation_type IS NULL
                        OR existing_transfer.consolidation_type = '${TransactionConsolidationTypeEnum.TRANSFER_PAIR}'
                    )
                    ${operatedAtScopeSql('existing_transfer.operated_at')}
                    AND duplicate_tx.id != existing_transfer.id
                    AND duplicate_tx.consolidation_type IS NULL
                    AND CASE duplicate_tx.type
                        WHEN '${TransactionTypeEnum.EXPENSE}' THEN
                            ${buildIsBankRowSql('duplicate_tx')}
                            AND EXISTS (
                                SELECT 1 FROM mcc_categories
                                WHERE mcc_categories.id = duplicate_entry.mcc_category_id AND mcc_categories.mcc_group_id = ${TRANSFER_MCC_GROUP_ID}
                            )
                        ELSE duplicate_tx.external_source IS NULL AND duplicate_tx.to_account_id = target_entry.account_id
                    END
                    AND NOT EXISTS (
                        SELECT 1
                        FROM transaction_entries other_entry
                        WHERE other_entry.transaction_id = duplicate_tx.id
                            AND other_entry.deleted_at IS NULL
                            AND other_entry.id != duplicate_entry.id
                            AND NOT ${buildIsFeeSql('other_entry')}
                            AND NOT (
                                duplicate_tx.type = '${TransactionTypeEnum.TRANSFER}'
                                AND other_entry.type = '${TransactionEntryTypeEnum.DEBIT}'
                                AND other_entry.account_id = target_entry.account_id
                                AND other_entry.amount = target_entry.amount
                            )
                    )
                    AND NOT EXISTS (
                        SELECT 1
                        FROM transaction_entries existing_fee
                        INNER JOIN transaction_entries duplicate_fee ON
                            duplicate_fee.transaction_id = duplicate_tx.id
                            AND duplicate_fee.account_id = existing_fee.account_id
                            AND duplicate_fee.deleted_at IS NULL
                            AND ${buildIsFeeSql('duplicate_fee')}
                        WHERE existing_fee.transaction_id = existing_transfer.id
                            AND existing_fee.deleted_at IS NULL
                            AND existing_fee.original_transaction_id IS NULL
                            AND ${buildIsFeeSql('existing_fee')}
                    )
                    AND duplicate_tx.type = ${ACCEPTED_DUPLICATE_TYPE_SQL}
            ), ranked_candidates AS (
                SELECT
                    *,
                    ROW_NUMBER() OVER (PARTITION BY existingTransferId ORDER BY timeDiff, duplicateTransactionId) as existingTransferRank,
                    ROW_NUMBER() OVER (PARTITION BY duplicateTransactionId ORDER BY timeDiff, existingTransferId) as duplicateRank
                FROM candidate_rows candidate
                WHERE ${buildNotSeparatedFromMembersSql('candidate.duplicateTransactionId', 'candidate.existingTransferId')}
            )
            SELECT 'AUTO_MANUAL_TRANSFER_DUPLICATE' as confidenceBucket, existingTransferId, existingTransferTitle, duplicateTransactionId,
                duplicateTransactionTitle, sourceAccountId, targetAccountId, sourceAmount, amount, exchangeRate, timeDiff
            FROM ranked_candidates
            WHERE existingTransferRank = 1 AND duplicateRank = 1
`;
