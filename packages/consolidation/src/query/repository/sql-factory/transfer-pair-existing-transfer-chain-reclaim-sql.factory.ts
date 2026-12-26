import {
    TransactionConsolidationTypeEnum,
    TransactionEntryKindEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    buildNotRejectedMembersSql
} from '@budgie/contracts';

import { IBAN_BRIDGE_CHAIN_FX_TOLERANCE } from '../../../shared/constant/iban-bridge-chain-fx-tolerance.constant';
import { TRANSFER_MCC_GROUP_ID } from '../../../shared/constant/transfer-mcc-group-id.constant';
import { TRANSFER_PAIR_FAST_TIME_WINDOW_SECONDS } from '../../../shared/constant/transfer-pair-fast-time-window.constant';
import { buildHasMergedMemberSql } from '../../utils/build-has-merged-member-sql.util';
import { buildIsHandEnteredTransferSql } from '../../utils/build-is-hand-entered-transfer-sql.util';
import { operatedAtScopeSql } from '../../utils/operated-at-scope-sql.util';
import { scopedSql } from '../../utils/scoped-sql.util';

const BANK_OPERATED_AT_SQL = `CASE
                    WHEN ${buildHasMergedMemberSql('merged_tx.id', buildIsHandEnteredTransferSql('member'))}
                    THEN (
                        SELECT MIN(bank_member.operated_at)
                        FROM transactions bank_member
                        WHERE bank_member.consolidation_parent_transaction_id = merged_tx.id
                            AND bank_member.deleted_at IS NULL
                            AND NOT ${buildIsHandEnteredTransferSql('bank_member')}
                    )
                    ELSE merged_tx.operated_at
                END`;

export const EXISTING_TRANSFER_CHAIN_RECLAIM_CANDIDATES_SQL = scopedSql`
            SELECT
                'AUTO_EXISTING_TRANSFER_CHAIN_RECLAIM' as confidenceBucket,
                existingTransferId,
                existingTransferTitle,
                bridgeIncomeTransactionId,
                bridgeIncomeTransactionTitle,
                bridgeExpenseTransactionId,
                bridgeExpenseTransactionTitle,
                operatedAt,
                sourceAccountId,
                bridgeAccountId,
                targetAccountId,
                targetAccountIban,
                sourceAmount,
                bridgeAmount,
                targetAmount,
                sourceAmount * 1.0 / targetAmount as exchangeRate,
                timeDiff
            FROM (
                SELECT
                    existing_transfer.id as existingTransferId,
                    existing_transfer.title as existingTransferTitle,
                    bridge_income_tx.id as bridgeIncomeTransactionId,
                    bridge_income_tx.title as bridgeIncomeTransactionTitle,
                    bridge_expense_tx.id as bridgeExpenseTransactionId,
                    bridge_expense_tx.title as bridgeExpenseTransactionTitle,
                    existing_transfer.bankOperatedAt as operatedAt,
                    source_account.id as sourceAccountId,
                    bridge_account.id as bridgeAccountId,
                    target_account.id as targetAccountId,
                    target_account.iban as targetAccountIban,
                    existing_source_entry.amount as sourceAmount,
                    bridge_income_entry.amount as bridgeAmount,
                    existing_target_entry.amount as targetAmount,
                    MAX(
                        ABS(bridge_income_tx.operated_at - existing_transfer.bankOperatedAt),
                        ABS(bridge_expense_tx.operated_at - existing_transfer.bankOperatedAt)
                    ) as timeDiff,
                    ROW_NUMBER() OVER (
                        PARTITION BY existing_transfer.id
                        ORDER BY
                            MAX(
                                ABS(bridge_income_tx.operated_at - existing_transfer.bankOperatedAt),
                                ABS(bridge_expense_tx.operated_at - existing_transfer.bankOperatedAt)
                            ),
                            bridge_income_tx.id,
                            bridge_expense_tx.id
                    ) as existingTransferRank,
                    ROW_NUMBER() OVER (
                        PARTITION BY bridge_income_tx.id
                        ORDER BY
                            MAX(
                                ABS(bridge_income_tx.operated_at - existing_transfer.bankOperatedAt),
                                ABS(bridge_expense_tx.operated_at - existing_transfer.bankOperatedAt)
                            ),
                            existing_transfer.id,
                            bridge_expense_tx.id
                    ) as bridgeIncomeRank,
                    ROW_NUMBER() OVER (
                        PARTITION BY bridge_expense_tx.id
                        ORDER BY
                            MAX(
                                ABS(bridge_income_tx.operated_at - existing_transfer.bankOperatedAt),
                                ABS(bridge_expense_tx.operated_at - existing_transfer.bankOperatedAt)
                            ),
                            existing_transfer.id,
                            bridge_income_tx.id
                    ) as bridgeExpenseRank
                FROM (SELECT merged_tx.*, ${BANK_OPERATED_AT_SQL} as bankOperatedAt FROM transactions merged_tx) existing_transfer
                INNER JOIN accounts source_account ON
                    source_account.id = existing_transfer.from_account_id
                    AND source_account.deleted_at IS NULL
                    AND source_account.is_active = 1
                    AND source_account.iban IS NOT NULL
                    AND source_account.iban != ''
                INNER JOIN accounts target_account ON
                    target_account.id = existing_transfer.to_account_id
                    AND target_account.deleted_at IS NULL
                    AND target_account.is_active = 1
                    AND target_account.iban IS NOT NULL
                    AND target_account.iban != ''
                INNER JOIN transaction_entries existing_source_entry ON
                    existing_source_entry.transaction_id = existing_transfer.id
                    AND existing_source_entry.deleted_at IS NULL
                    AND existing_source_entry.original_transaction_id IS NULL
                    AND existing_source_entry.type = '${TransactionEntryTypeEnum.CREDIT}'
                    AND existing_source_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                    AND existing_source_entry.account_id = source_account.id
                    AND existing_source_entry.amount > 0
                INNER JOIN transaction_entries existing_target_entry ON
                    existing_target_entry.transaction_id = existing_transfer.id
                    AND existing_target_entry.deleted_at IS NULL
                    AND existing_target_entry.original_transaction_id IS NULL
                    AND existing_target_entry.type = '${TransactionEntryTypeEnum.DEBIT}'
                    AND existing_target_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                    AND existing_target_entry.account_id = target_account.id
                    AND existing_target_entry.amount > 0
                INNER JOIN transactions bridge_income_tx ON
                    bridge_income_tx.type = '${TransactionTypeEnum.INCOME}'
                    AND bridge_income_tx.deleted_at IS NULL
                    AND bridge_income_tx.consolidation_parent_transaction_id IS NULL
                    AND bridge_income_tx.operated_at BETWEEN existing_transfer.bankOperatedAt - ${TRANSFER_PAIR_FAST_TIME_WINDOW_SECONDS}
                        AND existing_transfer.bankOperatedAt + ${TRANSFER_PAIR_FAST_TIME_WINDOW_SECONDS}
                    ${operatedAtScopeSql('bridge_income_tx.operated_at')}
                INNER JOIN transaction_entries bridge_income_entry ON
                    bridge_income_entry.transaction_id = bridge_income_tx.id
                    AND bridge_income_entry.deleted_at IS NULL
                    AND bridge_income_entry.original_transaction_id IS NULL
                    AND bridge_income_entry.type = '${TransactionEntryTypeEnum.DEBIT}'
                    AND bridge_income_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                    AND bridge_income_entry.exchange_rate > 0
                    AND bridge_income_entry.amount = existing_target_entry.amount
                    AND bridge_income_entry.to_iban = source_account.iban
                    AND ABS(existing_source_entry.amount - (bridge_income_entry.amount / bridge_income_entry.exchange_rate)) / existing_source_entry.amount <= ${IBAN_BRIDGE_CHAIN_FX_TOLERANCE}
                INNER JOIN accounts bridge_account ON
                    bridge_account.id = bridge_income_entry.account_id
                    AND bridge_account.deleted_at IS NULL
                    AND bridge_account.is_active = 1
                    AND bridge_account.id != source_account.id
                    AND bridge_account.id != target_account.id
                INNER JOIN transactions bridge_expense_tx ON
                    bridge_expense_tx.type = '${TransactionTypeEnum.EXPENSE}'
                    AND bridge_expense_tx.deleted_at IS NULL
                    AND bridge_expense_tx.consolidation_parent_transaction_id IS NULL
                    AND bridge_expense_tx.operated_at BETWEEN existing_transfer.bankOperatedAt - ${TRANSFER_PAIR_FAST_TIME_WINDOW_SECONDS}
                        AND existing_transfer.bankOperatedAt + ${TRANSFER_PAIR_FAST_TIME_WINDOW_SECONDS}
                    ${operatedAtScopeSql('bridge_expense_tx.operated_at')}
                INNER JOIN transaction_entries bridge_expense_entry ON
                    bridge_expense_entry.transaction_id = bridge_expense_tx.id
                    AND bridge_expense_entry.deleted_at IS NULL
                    AND bridge_expense_entry.original_transaction_id IS NULL
                    AND bridge_expense_entry.type = '${TransactionEntryTypeEnum.CREDIT}'
                    AND bridge_expense_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                    AND bridge_expense_entry.account_id = bridge_account.id
                    AND bridge_expense_entry.amount = bridge_income_entry.amount
                    AND bridge_expense_entry.exchange_rate > 0
                    AND bridge_expense_entry.to_iban = target_account.iban
                LEFT JOIN mcc_categories bridge_income_mcc ON bridge_income_mcc.id = bridge_income_entry.mcc_category_id
                LEFT JOIN mcc_categories bridge_expense_mcc ON bridge_expense_mcc.id = bridge_expense_entry.mcc_category_id
                WHERE existing_transfer.type = '${TransactionTypeEnum.TRANSFER}'
                    AND existing_transfer.deleted_at IS NULL
                    AND existing_transfer.consolidation_parent_transaction_id IS NULL
                    AND existing_transfer.updated_by IS NULL
                    AND existing_transfer.consolidation_type = '${TransactionConsolidationTypeEnum.TRANSFER_PAIR}'
                    ${operatedAtScopeSql('existing_transfer.operated_at')}
                    AND source_account.id != target_account.id
                    AND (
                        bridge_income_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID}
                        OR bridge_expense_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID}
                    )
                    AND (bridge_income_mcc.mcc_group_id IS NULL OR bridge_income_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID})
                    AND (bridge_expense_mcc.mcc_group_id IS NULL OR bridge_expense_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID})
                    AND ${buildNotRejectedMembersSql(['existing_transfer.id', 'bridge_income_tx.id', 'bridge_expense_tx.id'])}
            )
            WHERE existingTransferRank = 1
                AND bridgeIncomeRank = 1
                AND bridgeExpenseRank = 1
`;
