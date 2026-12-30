import {
    CategorySourceEnum,
    ExternalSourceEnum,
    TransactionEntryKindEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    buildNotRejectedMembersSql,
    buildIsOwnRowSql
} from '@budgie/contracts';

import { IBAN_BRIDGE_CONSOLIDATION_TYPES_SQL } from '../../../shared/constant/iban-bridge-consolidation-types-sql.constant';
import { TRANSFER_MCC_GROUP_ID } from '../../../shared/constant/transfer-mcc-group-id.constant';
import { TRANSFER_PAIR_FAST_TIME_WINDOW_SECONDS } from '../../../shared/constant/transfer-pair-fast-time-window.constant';
import { buildCalibratedTransferExclusionSql } from '../../utils/build-calibrated-transfer-exclusion-sql.util';
import { operatedAtScopeSql } from '../../utils/operated-at-scope-sql.util';
import { scopedSql } from '../../utils/scoped-sql.util';

const buildMatchingOriginalLegSql = (candidateTxAlias: string, candidateEntryAlias: string): string => `EXISTS (
                        SELECT 1
                        FROM transaction_entries original_entry
                        INNER JOIN transactions original_tx ON
                            original_tx.id = original_entry.original_transaction_id
                            AND original_tx.deleted_at IS NULL
                            AND original_tx.updated_by IS NULL
                            AND original_tx.consolidation_parent_transaction_id = canonical_tx.id
                            AND original_tx.type = ${candidateTxAlias}.type
                            AND original_tx.external_source = '${ExternalSourceEnum.MONOBANK}'
                            AND original_tx.external_id = ${candidateTxAlias}.external_id
                        WHERE original_entry.transaction_id = canonical_tx.id
                            AND original_entry.deleted_at IS NULL
                            AND original_entry.original_transaction_id IS NOT NULL
                            AND original_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                            AND original_entry.account_id = ${candidateEntryAlias}.account_id
                            AND original_entry.type = ${candidateEntryAlias}.type
                            AND original_entry.amount = ${candidateEntryAlias}.amount
                    )`;

export const IBAN_BRIDGE_CANONICAL_DUPLICATE_CANDIDATES_SQL = scopedSql`
            WITH candidate_rows AS (
                SELECT
                    source_expense_tx.id as expenseTransactionId,
                    target_income_tx.id as incomeTransactionId,
                    canonical_tx.id as existingCanonicalTransferId,
                    source_account.id as sourceAccountId,
                    target_account.id as targetAccountId,
                    ABS(target_income_tx.operated_at - source_expense_tx.operated_at) as timeDiff,
                    CASE
                        WHEN target_account.iban = source_expense_entry.to_iban THEN 1
                        ELSE 0
                    END as directTargetMatch,
                    CASE
                        WHEN target_account.iban != source_expense_entry.to_iban
                            AND source_expense_tx.updated_by IS NULL
                            AND target_income_tx.updated_by IS NULL
                            AND canonical_tx.updated_by IS NULL
                            AND NOT EXISTS (
                                SELECT 1
                                FROM transaction_entries source_fee_entry
                                WHERE source_fee_entry.transaction_id IN (source_expense_tx.id, target_income_tx.id)
                                    AND source_fee_entry.deleted_at IS NULL
                                    AND (
                                        source_fee_entry.type = '${TransactionEntryTypeEnum.FEE}'
                                        OR source_fee_entry.category_source = '${CategorySourceEnum.FEE}'
                                    )
                            )
                            AND EXISTS (
                                SELECT 1
                                FROM accounts canonical_bridge_account
                                WHERE canonical_bridge_account.deleted_at IS NULL
                                    AND canonical_bridge_account.is_active = 1
                                    AND canonical_bridge_account.id != source_account.id
                                    AND canonical_bridge_account.id != target_account.id
                                    AND canonical_bridge_account.iban = source_expense_entry.to_iban
                                    AND EXISTS (
                                        SELECT 1
                                        FROM transaction_entries canonical_bridge_expense_entry
                                        INNER JOIN transactions canonical_bridge_expense_tx ON
                                            canonical_bridge_expense_tx.id = canonical_bridge_expense_entry.original_transaction_id
                                            AND canonical_bridge_expense_tx.type = '${TransactionTypeEnum.EXPENSE}'
                                            AND canonical_bridge_expense_tx.deleted_at IS NULL
                                            AND canonical_bridge_expense_tx.updated_by IS NULL
                                            AND canonical_bridge_expense_tx.consolidation_parent_transaction_id = canonical_tx.id
                                        WHERE canonical_bridge_expense_entry.transaction_id = canonical_tx.id
                                            AND canonical_bridge_expense_entry.deleted_at IS NULL
                                            AND canonical_bridge_expense_entry.original_transaction_id IS NOT NULL
                                            AND canonical_bridge_expense_entry.account_id = canonical_bridge_account.id
                                            AND canonical_bridge_expense_entry.type = '${TransactionEntryTypeEnum.CREDIT}'
                                            AND canonical_bridge_expense_entry.amount = target_income_entry.amount
                                            AND canonical_bridge_expense_entry.to_iban = target_account.iban
                                    )
                                    AND EXISTS (
                                        SELECT 1
                                        FROM transaction_entries canonical_bridge_income_entry
                                        INNER JOIN transactions canonical_bridge_income_tx ON
                                            canonical_bridge_income_tx.id = canonical_bridge_income_entry.original_transaction_id
                                            AND canonical_bridge_income_tx.type = '${TransactionTypeEnum.INCOME}'
                                            AND canonical_bridge_income_tx.deleted_at IS NULL
                                            AND canonical_bridge_income_tx.updated_by IS NULL
                                            AND canonical_bridge_income_tx.consolidation_parent_transaction_id = canonical_tx.id
                                        WHERE canonical_bridge_income_entry.transaction_id = canonical_tx.id
                                            AND canonical_bridge_income_entry.deleted_at IS NULL
                                            AND canonical_bridge_income_entry.original_transaction_id IS NOT NULL
                                            AND canonical_bridge_income_entry.account_id = canonical_bridge_account.id
                                            AND canonical_bridge_income_entry.type = '${TransactionEntryTypeEnum.DEBIT}'
                                            AND canonical_bridge_income_entry.amount = target_income_entry.amount
                                            AND canonical_bridge_income_entry.to_iban = source_account.iban
                                    )
                            )
                        THEN 1
                        ELSE 0
                    END as bridgeTopologyMatch
                FROM transaction_entries source_expense_entry
                INNER JOIN transactions source_expense_tx ON
                    source_expense_entry.transaction_id = source_expense_tx.id
                    AND source_expense_tx.type = '${TransactionTypeEnum.EXPENSE}'
                    AND source_expense_tx.external_source = '${ExternalSourceEnum.MONOBANK}'
                    AND source_expense_tx.external_id IS NOT NULL
                    AND source_expense_tx.external_id != ''
                    AND source_expense_tx.deleted_at IS NULL
                    AND source_expense_tx.consolidation_parent_transaction_id IS NULL AND ${buildIsOwnRowSql('source_expense_tx')}
                INNER JOIN accounts source_account ON
                    source_account.id = source_expense_entry.account_id
                    AND source_account.deleted_at IS NULL
                    AND source_account.is_active = 1
                    AND source_account.iban IS NOT NULL
                    AND source_account.iban != ''
                INNER JOIN accounts target_account ON
                    target_account.deleted_at IS NULL
                    AND target_account.is_active = 1
                    AND target_account.iban IS NOT NULL
                    AND target_account.iban != ''
                    AND target_account.id != source_account.id
                INNER JOIN transactions target_income_tx ON
                    target_income_tx.type = '${TransactionTypeEnum.INCOME}'
                    AND target_income_tx.external_source = '${ExternalSourceEnum.MONOBANK}'
                    AND target_income_tx.external_id IS NOT NULL
                    AND target_income_tx.external_id != ''
                    AND target_income_tx.deleted_at IS NULL
                    AND target_income_tx.consolidation_parent_transaction_id IS NULL AND ${buildIsOwnRowSql('target_income_tx')}
                    AND target_income_tx.operated_at BETWEEN source_expense_tx.operated_at - ${TRANSFER_PAIR_FAST_TIME_WINDOW_SECONDS}
                        AND source_expense_tx.operated_at + ${TRANSFER_PAIR_FAST_TIME_WINDOW_SECONDS}
                    ${operatedAtScopeSql('target_income_tx.operated_at')}
                INNER JOIN transaction_entries target_income_entry ON
                    target_income_entry.transaction_id = target_income_tx.id
                    AND target_income_entry.deleted_at IS NULL
                    AND target_income_entry.original_transaction_id IS NULL
                    AND target_income_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                    AND target_income_entry.account_id = target_account.id
                    AND target_income_entry.amount > 0
                    AND target_income_entry.exchange_rate > 0
                INNER JOIN transactions canonical_tx ON
                    canonical_tx.type = '${TransactionTypeEnum.TRANSFER}'
                    AND canonical_tx.deleted_at IS NULL
                    AND canonical_tx.consolidation_parent_transaction_id IS NULL AND ${buildIsOwnRowSql('canonical_tx')}
                    AND canonical_tx.consolidation_type IN (${IBAN_BRIDGE_CONSOLIDATION_TYPES_SQL})
                    AND canonical_tx.from_account_id = source_account.id
                    AND canonical_tx.to_account_id = target_account.id
                    AND canonical_tx.operated_at BETWEEN source_expense_tx.operated_at - ${TRANSFER_PAIR_FAST_TIME_WINDOW_SECONDS}
                        AND source_expense_tx.operated_at + ${TRANSFER_PAIR_FAST_TIME_WINDOW_SECONDS}
                    ${operatedAtScopeSql('canonical_tx.operated_at')}
                LEFT JOIN mcc_categories source_expense_mcc ON source_expense_mcc.id = source_expense_entry.mcc_category_id
                LEFT JOIN mcc_categories target_income_mcc ON target_income_mcc.id = target_income_entry.mcc_category_id
                WHERE source_expense_entry.deleted_at IS NULL
                    AND source_expense_entry.original_transaction_id IS NULL
                    AND source_expense_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                    AND source_expense_entry.exchange_rate > 0
                    AND source_expense_entry.amount > 0
                    ${operatedAtScopeSql('source_expense_tx.operated_at')}
                    AND ${buildCalibratedTransferExclusionSql('source_expense_tx', 'source_account.id')}
                    AND ${buildCalibratedTransferExclusionSql('target_income_tx', 'target_account.id')}
                    AND source_expense_entry.to_iban IS NOT NULL
                    AND source_expense_entry.to_iban != ''
                    AND source_expense_entry.type = '${TransactionEntryTypeEnum.CREDIT}'
                    AND target_income_entry.type = '${TransactionEntryTypeEnum.DEBIT}'
                    AND (
                        source_expense_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID}
                        OR target_income_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID}
                    )
                    AND (source_expense_mcc.mcc_group_id IS NULL OR source_expense_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID})
                    AND (target_income_mcc.mcc_group_id IS NULL OR target_income_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID})
                    AND ${buildMatchingOriginalLegSql('source_expense_tx', 'source_expense_entry')}
                    AND ${buildMatchingOriginalLegSql('target_income_tx', 'target_income_entry')}
                    AND EXISTS (
                        SELECT 1
                        FROM transaction_entries canonical_source_entry
                        WHERE canonical_source_entry.transaction_id = canonical_tx.id
                            AND canonical_source_entry.deleted_at IS NULL
                            AND canonical_source_entry.original_transaction_id IS NULL
                            AND canonical_source_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                            AND canonical_source_entry.type = '${TransactionEntryTypeEnum.CREDIT}'
                            AND canonical_source_entry.account_id = source_account.id
                            AND canonical_source_entry.amount = source_expense_entry.amount
                    )
                    AND EXISTS (
                        SELECT 1
                        FROM transaction_entries canonical_target_entry
                        WHERE canonical_target_entry.transaction_id = canonical_tx.id
                            AND canonical_target_entry.deleted_at IS NULL
                            AND canonical_target_entry.original_transaction_id IS NULL
                            AND canonical_target_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                            AND canonical_target_entry.type = '${TransactionEntryTypeEnum.DEBIT}'
                            AND canonical_target_entry.account_id = target_account.id
                            AND canonical_target_entry.amount = target_income_entry.amount
                    )
            ),
            ranked_rows AS (
                SELECT
                    *,
                    ROW_NUMBER() OVER (
                        PARTITION BY expenseTransactionId
                        ORDER BY
                            directTargetMatch DESC,
                            timeDiff,
                            existingCanonicalTransferId,
                            incomeTransactionId
                    ) as expenseRank,
                    ROW_NUMBER() OVER (
                        PARTITION BY incomeTransactionId
                        ORDER BY
                            directTargetMatch DESC,
                            timeDiff,
                            existingCanonicalTransferId,
                            expenseTransactionId
                    ) as incomeRank,
                    SUM(bridgeTopologyMatch) OVER (PARTITION BY expenseTransactionId) as bridgeExpenseMatchCount,
                    SUM(bridgeTopologyMatch) OVER (PARTITION BY incomeTransactionId) as bridgeIncomeMatchCount,
                    SUM(bridgeTopologyMatch) OVER (PARTITION BY existingCanonicalTransferId) as bridgeCanonicalMatchCount
                FROM candidate_rows
                WHERE (directTargetMatch = 1 OR bridgeTopologyMatch = 1)
                    AND ${buildNotRejectedMembersSql(['existingCanonicalTransferId', 'expenseTransactionId', 'incomeTransactionId'])}
            )
            SELECT
                'AUTO_IBAN_BRIDGE_CANONICAL_DUPLICATE' as confidenceBucket,
                expenseTransactionId,
                incomeTransactionId,
                existingCanonicalTransferId,
                sourceAccountId,
                targetAccountId,
                timeDiff
            FROM ranked_rows
            WHERE expenseRank = 1
                AND incomeRank = 1
                AND (
                    directTargetMatch = 1
                    OR (
                        bridgeTopologyMatch = 1
                        AND bridgeExpenseMatchCount = 1
                        AND bridgeIncomeMatchCount = 1
                        AND bridgeCanonicalMatchCount = 1
                    )
                )
`;
