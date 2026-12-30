import {
    TransactionConsolidationTypeEnum,
    TransactionEntryKindEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    UNTRACKED_OWN_ACCOUNT_EXTERNAL_ID,
    buildIsOwnRowSql
} from '@budgie/contracts';

import { EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS } from '../../../shared/constant/existing-transfer-duplicate-time-window.constant';
import { operatedAtScopeSql } from '../../utils/operated-at-scope-sql.util';
import { scopedSql } from '../../utils/scoped-sql.util';

import { HAS_NO_REMOVED_INCOME_SQL } from './removed-income-sql.factory';
import { EXISTING_TRANSFER_INCOME_GUARD_SQL } from './transfer-pair-existing-transfer-income-guard-sql.factory';

export const EXISTING_TRANSFER_EXACT_INCOME_PAIRS_SQL = scopedSql`SELECT
                    'AUTO_EXISTING_TRANSFER_INCOME_DUPLICATE' as confidenceBucket,
                    existing_transfer.id as existingTransferId,
                    existing_transfer.title as existingTransferTitle,
                    income_tx.id as duplicateTransactionId,
                    income_tx.title as duplicateTransactionTitle,
                    source_account.id as sourceAccountId,
                    source_account.title as sourceAccountTitle,
                    target_account.id as targetAccountId,
                    target_account.title as targetAccountTitle,
                    target_entry.id as existingTransferTargetEntryId,
                    source_entry.amount as sourceAmount,
                    target_entry.amount as existingTransferTargetAmount,
                    income_entry.amount as amount,
                    CASE WHEN source_account.instrument_id != target_account.instrument_id THEN source_entry.amount * 1.0 / income_entry.amount ELSE 1 END as exchangeRate,
                    0 as amountDelta,
                    ABS(income_tx.operated_at - existing_transfer.operated_at) as timeDiff
                FROM transactions existing_transfer INDEXED BY transactions_visible_type_operated_idx
                INNER JOIN transaction_entries source_entry INDEXED BY transaction_entries_live_transaction_account_amount_idx ON
                    source_entry.transaction_id = existing_transfer.id
                    AND source_entry.deleted_at IS NULL
                    AND source_entry.original_transaction_id IS NULL
                    AND source_entry.type = '${TransactionEntryTypeEnum.CREDIT}'
                    AND source_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                    AND source_entry.account_id = existing_transfer.from_account_id
                INNER JOIN accounts source_account ON
                    source_account.id = source_entry.account_id
                    AND source_account.deleted_at IS NULL
                    AND source_account.is_active = 1
                INNER JOIN transaction_entries target_entry INDEXED BY transaction_entries_live_transaction_account_amount_idx ON
                    target_entry.transaction_id = existing_transfer.id
                    AND target_entry.deleted_at IS NULL
                    AND target_entry.original_transaction_id IS NULL
                    AND target_entry.type = '${TransactionEntryTypeEnum.DEBIT}'
                    AND target_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                    AND target_entry.amount > 0
                    AND target_entry.account_id = existing_transfer.to_account_id
                INNER JOIN accounts target_account ON
                    target_account.id = target_entry.account_id
                    AND target_account.deleted_at IS NULL
                    AND target_account.is_active = 1
                CROSS JOIN transactions income_tx INDEXED BY transactions_visible_type_operated_idx
                    ON income_tx.type = '${TransactionTypeEnum.INCOME}'
                    AND income_tx.deleted_at IS NULL
                    AND income_tx.consolidation_parent_transaction_id IS NULL AND ${buildIsOwnRowSql('income_tx')}
                    AND income_tx.operated_at BETWEEN existing_transfer.operated_at - ${EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS}
                        AND existing_transfer.operated_at + ${EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS}
                    ${operatedAtScopeSql('income_tx.operated_at')}
                INNER JOIN transaction_entries income_entry INDEXED BY transaction_entries_live_transaction_account_amount_idx ON
                    income_entry.transaction_id = income_tx.id
                    AND income_entry.deleted_at IS NULL
                    AND income_entry.original_transaction_id IS NULL
                    AND income_entry.type = '${TransactionEntryTypeEnum.DEBIT}'
                    AND income_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                    AND income_entry.amount > 0
                    AND income_entry.account_id = target_account.id
                    AND income_entry.amount = target_entry.amount
                LEFT JOIN mcc_categories income_mcc ON income_mcc.id = income_entry.mcc_category_id
                WHERE existing_transfer.type = '${TransactionTypeEnum.TRANSFER}'
                    AND existing_transfer.deleted_at IS NULL
                    AND existing_transfer.consolidation_parent_transaction_id IS NULL AND ${buildIsOwnRowSql('existing_transfer')}
                    AND (
                        existing_transfer.consolidation_type IS NULL
                        OR (existing_transfer.consolidation_type = '${TransactionConsolidationTypeEnum.TRANSFER_PAIR}' AND existing_transfer.updated_by IS NULL)
                    )
                    AND existing_transfer.from_account_id IS NOT NULL
                    AND existing_transfer.to_account_id IS NOT NULL
                    ${operatedAtScopeSql('existing_transfer.operated_at')}
                    AND source_account.id != target_account.id
                    AND ${EXISTING_TRANSFER_INCOME_GUARD_SQL}
                    AND ${HAS_NO_REMOVED_INCOME_SQL}
                    AND NOT EXISTS (
                        WITH RECURSIVE transfer_members(id) AS (VALUES (existing_transfer.id) UNION SELECT moved.original_transaction_id FROM transfer_members
                            CROSS JOIN transaction_entries moved INDEXED BY transaction_entries_refund_tx_idx ON
                                moved.transaction_id = transfer_members.id AND moved.deleted_at IS NULL AND moved.original_transaction_id IS NOT NULL)
                        SELECT 1 FROM transfer_members
                        CROSS JOIN transaction_entries member_entry INDEXED BY transaction_entries_refund_tx_idx ON
                            member_entry.transaction_id = transfer_members.id AND member_entry.deleted_at IS NULL AND member_entry.original_transaction_id IS NOT NULL
                            AND member_entry.type = '${TransactionEntryTypeEnum.DEBIT}' AND member_entry.account_id = income_entry.account_id
                        CROSS JOIN transactions member ON member.id = member_entry.original_transaction_id AND member.deleted_at IS NULL
                        WHERE member.external_source = income_tx.external_source AND (member.external_id IS NOT income_tx.external_id OR COALESCE(member.external_id, '') = '')
                            AND (member.type = '${TransactionTypeEnum.INCOME}' OR (member_entry.external_id IS NOT NULL AND member_entry.external_id IS NOT NULLIF(income_tx.external_id, '')) OR member.from_account_id IN (SELECT id FROM accounts WHERE external_id = '${UNTRACKED_OWN_ACCOUNT_EXTERNAL_ID}'))
                    )`;
