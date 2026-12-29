import { TransactionEntryKindEnum, TransactionEntryTypeEnum, TransactionTypeEnum, buildNotRejectedMembersSql } from '@budgie/contracts';

import { IBAN_BRIDGE_CHAIN_FX_TOLERANCE } from '../../../shared/constant/iban-bridge-chain-fx-tolerance.constant';
import { TRANSFER_MCC_GROUP_ID } from '../../../shared/constant/transfer-mcc-group-id.constant';
import { TRANSFER_PAIR_FAST_TIME_WINDOW_SECONDS } from '../../../shared/constant/transfer-pair-fast-time-window.constant';
import { operatedAtScopeSql } from '../../utils/operated-at-scope-sql.util';
import { scopedLiveEntryIndexSql } from '../../utils/scoped-live-entry-index-sql.util';
import { scopedSql } from '../../utils/scoped-sql.util';

const OUTCOME_KEY_SQL = `source_account.id || ':' || bridge_account.id || ':' || target_account.id || ':' || source_expense_entry.amount || ':' || target_income_entry.amount`;

export const IBAN_BRIDGE_CHAIN_TRANSFER_CANDIDATES_SQL = scopedSql`
            SELECT
                'AUTO_IBAN_BRIDGE_CHAIN_TRANSFER' as confidenceBucket,
                sourceExpenseTransactionId,
                sourceExpenseTransactionTitle,
                sourceExpenseEntryToIban,
                bridgeIncomeTransactionId,
                bridgeIncomeTransactionTitle,
                bridgeExpenseTransactionId,
                bridgeExpenseTransactionTitle,
                targetIncomeTransactionId,
                targetIncomeTransactionTitle,
                operatedAt,
                sourceAccountId,
                bridgeAccountId,
                targetAccountId,
                sourceAmount,
                bridgeAmount,
                targetAmount,
                sourceAmount * 1.0 / targetAmount as exchangeRate,
                timeDiff,
                isAmbiguous
            FROM (
                SELECT
                    source_expense_tx.id as sourceExpenseTransactionId,
                    source_expense_tx.title as sourceExpenseTransactionTitle,
                    source_expense_entry.to_iban as sourceExpenseEntryToIban,
                    bridge_income_tx.id as bridgeIncomeTransactionId,
                    bridge_income_tx.title as bridgeIncomeTransactionTitle,
                    bridge_expense_tx.id as bridgeExpenseTransactionId,
                    bridge_expense_tx.title as bridgeExpenseTransactionTitle,
                    target_income_tx.id as targetIncomeTransactionId,
                    target_income_tx.title as targetIncomeTransactionTitle,
                    source_expense_tx.operated_at as operatedAt,
                    source_account.id as sourceAccountId,
                    bridge_account.id as bridgeAccountId,
                    target_account.id as targetAccountId,
                    source_expense_entry.amount as sourceAmount,
                    bridge_income_entry.amount as bridgeAmount,
                    target_income_entry.amount as targetAmount,
                    MAX(
                        ABS(bridge_income_tx.operated_at - source_expense_tx.operated_at),
                        ABS(bridge_expense_tx.operated_at - source_expense_tx.operated_at),
                        ABS(target_income_tx.operated_at - source_expense_tx.operated_at)
                    ) as timeDiff,
                    MIN(${OUTCOME_KEY_SQL}) OVER same_payments != MAX(${OUTCOME_KEY_SQL}) OVER same_payments as isAmbiguous,
                    MIN(source_expense_entry.id) OVER same_payments != MAX(source_expense_entry.id) OVER same_payments as hasSeveralSourceExpenseEntries,
                    MIN(bridge_income_entry.id) OVER same_payments != MAX(bridge_income_entry.id) OVER same_payments as hasSeveralBridgeIncomeEntries,
                    MIN(bridge_expense_entry.id) OVER same_payments != MAX(bridge_expense_entry.id) OVER same_payments as hasSeveralBridgeExpenseEntries,
                    MIN(target_income_entry.id) OVER same_payments != MAX(target_income_entry.id) OVER same_payments as hasSeveralTargetIncomeEntries,
                    ROW_NUMBER() OVER (
                        PARTITION BY source_expense_tx.id
                        ORDER BY
                            MAX(
                                ABS(bridge_income_tx.operated_at - source_expense_tx.operated_at),
                                ABS(bridge_expense_tx.operated_at - source_expense_tx.operated_at),
                                ABS(target_income_tx.operated_at - source_expense_tx.operated_at)
                            ),
                            bridge_income_tx.id,
                            bridge_expense_tx.id,
                            target_income_tx.id
                    ) as sourceExpenseRank,
                    ROW_NUMBER() OVER (
                        PARTITION BY bridge_income_tx.id
                        ORDER BY
                            MAX(
                                ABS(bridge_income_tx.operated_at - source_expense_tx.operated_at),
                                ABS(bridge_expense_tx.operated_at - source_expense_tx.operated_at),
                                ABS(target_income_tx.operated_at - source_expense_tx.operated_at)
                            ),
                            source_expense_tx.id,
                            bridge_expense_tx.id,
                            target_income_tx.id
                    ) as bridgeIncomeRank,
                    ROW_NUMBER() OVER (
                        PARTITION BY bridge_expense_tx.id
                        ORDER BY
                            MAX(
                                ABS(bridge_income_tx.operated_at - source_expense_tx.operated_at),
                                ABS(bridge_expense_tx.operated_at - source_expense_tx.operated_at),
                                ABS(target_income_tx.operated_at - source_expense_tx.operated_at)
                            ),
                            source_expense_tx.id,
                            bridge_income_tx.id,
                            target_income_tx.id
                    ) as bridgeExpenseRank,
                    ROW_NUMBER() OVER (
                        PARTITION BY target_income_tx.id
                        ORDER BY
                            MAX(
                                ABS(bridge_income_tx.operated_at - source_expense_tx.operated_at),
                                ABS(bridge_expense_tx.operated_at - source_expense_tx.operated_at),
                                ABS(target_income_tx.operated_at - source_expense_tx.operated_at)
                            ),
                            source_expense_tx.id,
                            bridge_income_tx.id,
                            bridge_expense_tx.id
                    ) as targetIncomeRank
                FROM transaction_entries source_expense_entry${scopedLiveEntryIndexSql}
                INNER JOIN transactions source_expense_tx ON
                    source_expense_entry.transaction_id = source_expense_tx.id
                    AND source_expense_tx.type = '${TransactionTypeEnum.EXPENSE}'
                    AND source_expense_tx.deleted_at IS NULL
                    AND source_expense_tx.consolidation_parent_transaction_id IS NULL
                INNER JOIN accounts source_account ON
                    source_account.id = source_expense_entry.account_id
                    AND source_account.deleted_at IS NULL
                    AND source_account.is_active = 1
                    AND source_account.iban IS NOT NULL
                    AND source_account.iban != ''
                INNER JOIN transactions bridge_income_tx ON
                    bridge_income_tx.type = '${TransactionTypeEnum.INCOME}'
                    AND bridge_income_tx.deleted_at IS NULL
                    AND bridge_income_tx.consolidation_parent_transaction_id IS NULL
                    AND bridge_income_tx.operated_at BETWEEN source_expense_tx.operated_at - ${TRANSFER_PAIR_FAST_TIME_WINDOW_SECONDS}
                        AND source_expense_tx.operated_at + ${TRANSFER_PAIR_FAST_TIME_WINDOW_SECONDS}
                    ${operatedAtScopeSql('+bridge_income_tx.operated_at')}
                INNER JOIN transaction_entries bridge_income_entry${scopedLiveEntryIndexSql} ON
                    bridge_income_entry.transaction_id = bridge_income_tx.id
                    AND bridge_income_entry.deleted_at IS NULL
                    AND bridge_income_entry.original_transaction_id IS NULL
                    AND bridge_income_entry.type = '${TransactionEntryTypeEnum.DEBIT}'
                    AND bridge_income_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                    AND bridge_income_entry.exchange_rate > 0
                    AND bridge_income_entry.amount > 0
                    AND bridge_income_entry.to_iban = source_account.iban
                INNER JOIN accounts bridge_account ON
                    bridge_account.id = bridge_income_entry.account_id
                    AND bridge_account.deleted_at IS NULL
                    AND bridge_account.is_active = 1
                INNER JOIN transactions bridge_expense_tx ON
                    bridge_expense_tx.type = '${TransactionTypeEnum.EXPENSE}'
                    AND bridge_expense_tx.deleted_at IS NULL
                    AND bridge_expense_tx.consolidation_parent_transaction_id IS NULL
                    AND bridge_expense_tx.operated_at BETWEEN source_expense_tx.operated_at - ${TRANSFER_PAIR_FAST_TIME_WINDOW_SECONDS}
                        AND source_expense_tx.operated_at + ${TRANSFER_PAIR_FAST_TIME_WINDOW_SECONDS}
                    ${operatedAtScopeSql('+bridge_expense_tx.operated_at')}
                INNER JOIN transaction_entries bridge_expense_entry${scopedLiveEntryIndexSql} ON
                    bridge_expense_entry.transaction_id = bridge_expense_tx.id
                    AND bridge_expense_entry.deleted_at IS NULL
                    AND bridge_expense_entry.original_transaction_id IS NULL
                    AND bridge_expense_entry.type = '${TransactionEntryTypeEnum.CREDIT}'
                    AND bridge_expense_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                    AND bridge_expense_entry.account_id = bridge_account.id
                    AND bridge_expense_entry.amount = bridge_income_entry.amount
                    AND bridge_expense_entry.exchange_rate > 0
                    AND bridge_expense_entry.to_iban IS NOT NULL
                    AND bridge_expense_entry.to_iban != ''
                INNER JOIN transactions target_income_tx ON
                    target_income_tx.type = '${TransactionTypeEnum.INCOME}'
                    AND target_income_tx.deleted_at IS NULL
                    AND target_income_tx.consolidation_parent_transaction_id IS NULL
                    AND target_income_tx.operated_at BETWEEN source_expense_tx.operated_at - ${TRANSFER_PAIR_FAST_TIME_WINDOW_SECONDS}
                        AND source_expense_tx.operated_at + ${TRANSFER_PAIR_FAST_TIME_WINDOW_SECONDS}
                    ${operatedAtScopeSql('+target_income_tx.operated_at')}
                INNER JOIN transaction_entries target_income_entry${scopedLiveEntryIndexSql} ON
                    target_income_entry.transaction_id = target_income_tx.id
                    AND target_income_entry.deleted_at IS NULL
                    AND target_income_entry.original_transaction_id IS NULL
                    AND target_income_entry.type = '${TransactionEntryTypeEnum.DEBIT}'
                    AND target_income_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                    AND target_income_entry.amount = bridge_expense_entry.amount
                    AND target_income_entry.exchange_rate > 0
                INNER JOIN accounts target_account ON
                    target_account.id = target_income_entry.account_id
                    AND target_account.deleted_at IS NULL
                    AND target_account.is_active = 1
                    AND target_account.iban = bridge_expense_entry.to_iban
                    AND target_account.iban = source_expense_entry.to_iban
                LEFT JOIN mcc_categories source_expense_mcc ON source_expense_mcc.id = source_expense_entry.mcc_category_id
                LEFT JOIN mcc_categories bridge_income_mcc ON bridge_income_mcc.id = bridge_income_entry.mcc_category_id
                LEFT JOIN mcc_categories bridge_expense_mcc ON bridge_expense_mcc.id = bridge_expense_entry.mcc_category_id
                LEFT JOIN mcc_categories target_income_mcc ON target_income_mcc.id = target_income_entry.mcc_category_id
                WHERE source_expense_entry.deleted_at IS NULL
                    AND source_expense_entry.original_transaction_id IS NULL
                    AND source_expense_entry.type = '${TransactionEntryTypeEnum.CREDIT}'
                    AND source_expense_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                    AND source_expense_entry.exchange_rate > 0
                    AND source_expense_entry.amount > 0
                    ${operatedAtScopeSql('source_expense_tx.operated_at')}
                    AND source_expense_entry.to_iban IS NOT NULL
                    AND source_expense_entry.to_iban != ''
                    AND source_account.id != bridge_account.id
                    AND bridge_account.id != target_account.id
                    AND source_account.id != target_account.id
                    AND ABS(source_expense_entry.amount - (bridge_income_entry.amount / bridge_income_entry.exchange_rate)) / source_expense_entry.amount <= ${IBAN_BRIDGE_CHAIN_FX_TOLERANCE}
                    AND (
                        source_expense_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID}
                        OR bridge_income_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID}
                        OR bridge_expense_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID}
                        OR target_income_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID}
                    )
                    AND (source_expense_mcc.mcc_group_id IS NULL OR source_expense_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID})
                    AND (bridge_income_mcc.mcc_group_id IS NULL OR bridge_income_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID})
                    AND (bridge_expense_mcc.mcc_group_id IS NULL OR bridge_expense_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID})
                    AND (target_income_mcc.mcc_group_id IS NULL OR target_income_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID})
                    AND ${buildNotRejectedMembersSql(['source_expense_tx.id', 'bridge_income_tx.id', 'bridge_expense_tx.id', 'target_income_tx.id'])}
                WINDOW same_payments AS (PARTITION BY source_expense_tx.id, bridge_income_tx.id, bridge_expense_tx.id, target_income_tx.id)
            )
            WHERE (sourceExpenseRank = 1 OR (isAmbiguous AND hasSeveralSourceExpenseEntries))
                AND (bridgeIncomeRank = 1 OR (isAmbiguous AND hasSeveralBridgeIncomeEntries))
                AND (bridgeExpenseRank = 1 OR (isAmbiguous AND hasSeveralBridgeExpenseEntries))
                AND (targetIncomeRank = 1 OR (isAmbiguous AND hasSeveralTargetIncomeEntries))
`;
