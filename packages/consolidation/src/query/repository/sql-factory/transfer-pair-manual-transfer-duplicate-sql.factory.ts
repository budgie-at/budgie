import {
    AccountTypeEnum,
    ATM_CASH_WITHDRAWAL_MCC,
    buildNotSeparatedFromMembersSql,
    CategorySourceEnum,
    TransactionConsolidationTypeEnum,
    TransactionEntryKindEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum
} from '@budgie/contracts';

import { EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS } from '../../../shared/constant/existing-transfer-duplicate-time-window.constant';
import { IBAN_BRIDGE_CHAIN_FX_TOLERANCE } from '../../../shared/constant/iban-bridge-chain-fx-tolerance.constant';
import { IBAN_BRIDGE_CONSOLIDATION_TYPES_SQL } from '../../../shared/constant/iban-bridge-consolidation-types-sql.constant';
import { MANUAL_TRANSFER_DUPLICATE_BUCKET } from '../../../shared/constant/manual-transfer-duplicate-bucket.constant';
import { TRANSFER_MCC_GROUP_ID } from '../../../shared/constant/transfer-mcc-group-id.constant';
import { buildHasMergedMemberSql } from '../../utils/build-has-merged-member-sql.util';
import { buildHasSourceExpenseSql } from '../../utils/build-has-source-expense-sql.util';
import { buildIsBankRowSql } from '../../utils/build-is-bank-row-sql.util';
import { buildIsHandEnteredTransferSql } from '../../utils/build-is-hand-entered-transfer-sql.util';
import { buildIsUnknownIbanSql } from '../../utils/build-is-unknown-iban-sql.util';
import { operatedAtScopeSql } from '../../utils/operated-at-scope-sql.util';
import { scopedSql } from '../../utils/scoped-sql.util';

const CASH_MCC_CODES_SQL = `'6010', '${ATM_CASH_WITHDRAWAL_MCC}'`;
const MERCHANT_MCC_CODES_SQL = ['5811', '6211', '6300', '6381', '6399', '6513', '6760', '7012', '7032', '7033']
    .map(code => `'${code}'`)
    .join(', ');

const buildPrimaryLegSql = (alias: string, transactionAlias: string, type: TransactionEntryTypeEnum): string => `
                    ${alias}.transaction_id = ${transactionAlias}.id
                    AND ${alias}.deleted_at IS NULL
                    AND ${alias}.original_transaction_id IS NULL
                    AND ${alias}.type = '${type}'
                    AND ${alias}.kind = '${TransactionEntryKindEnum.PRIMARY}'
                    AND ${alias}.amount > 0`;

const buildIsFeeSql = (alias: string): string =>
    `(${alias}.type = '${TransactionEntryTypeEnum.FEE}' OR ${alias}.category_source = '${CategorySourceEnum.FEE}')`;

const isWithinBridgeToleranceSql = (amount: string, bridgeAmount: string): string =>
    `ABS(${amount} - ${bridgeAmount}) * 1.0 / ${bridgeAmount} <= ${IBAN_BRIDGE_CHAIN_FX_TOLERANCE}`;

const ACCEPTED_DUPLICATE_TYPE_SQL = `CASE
                        WHEN existing_transfer.consolidation_type IS NULL
                        THEN CASE
                            WHEN existing_transfer.external_source IS NULL
                                AND (source_account.instrument_id = target_account.instrument_id OR target_account.type != '${AccountTypeEnum.BANK_SYNC}')
                            THEN '${TransactionTypeEnum.EXPENSE}'
                        END
                        WHEN existing_transfer.consolidation_type IN (${IBAN_BRIDGE_CONSOLIDATION_TYPES_SQL})
                        THEN CASE
                            WHEN NOT ${buildHasMergedMemberSql('existing_transfer.id', buildIsHandEnteredTransferSql('member'))}
                                AND (existing_transfer.consolidation_type = '${TransactionConsolidationTypeEnum.IBAN_BRIDGE_TRANSFER}' OR ${buildHasSourceExpenseSql('existing_transfer')})
                            THEN '${TransactionTypeEnum.TRANSFER}'
                        END
                        ELSE (
                            SELECT CASE
                                WHEN SUM(${buildIsHandEnteredTransferSql('member')}) = 1
                                    AND SUM(member.type = '${TransactionTypeEnum.INCOME}') = COUNT(*) - 1
                                THEN '${TransactionTypeEnum.EXPENSE}'
                                WHEN MIN(member.type != '${TransactionTypeEnum.TRANSFER}' AND ${buildIsBankRowSql('member')}) = 1
                                    AND SUM(member.type = '${TransactionTypeEnum.EXPENSE}') = 1
                                THEN '${TransactionTypeEnum.TRANSFER}'
                            END
                            FROM transactions member
                            WHERE member.consolidation_parent_transaction_id = existing_transfer.id AND member.deleted_at IS NULL
                        )
                    END`;

export const MANUAL_TRANSFER_DUPLICATE_CANDIDATES_SQL = scopedSql`
            WITH candidate_rows AS MATERIALIZED (
                SELECT
                    CASE WHEN existing_transfer.consolidation_type IS NULL THEN '${MANUAL_TRANSFER_DUPLICATE_BUCKET}' ELSE 'AUTO_MERGED_TRANSFER_DUPLICATE' END as confidenceBucket,
                    existing_transfer.id as existingTransferId,
                    existing_transfer.title as existingTransferTitle,
                    duplicate_tx.id as duplicateTransactionId,
                    duplicate_tx.title as duplicateTransactionTitle,
                    source_entry.account_id as sourceAccountId,
                    target_entry.account_id as targetAccountId,
                    source_entry.amount as sourceAmount,
                    target_entry.amount as amount,
                    existing_transfer.exchange_rate as exchangeRate,
                    ABS(duplicate_tx.operated_at - existing_transfer.operated_at) as timeDiff,
                    COALESCE(NULLIF(duplicate_entry.to_iban, '') = NULLIF(target_account.iban, ''), 0) as isTargetIban,
                    ABS(duplicate_entry.amount - source_entry.amount) + ABS(COALESCE(duplicate_target_entry.amount, target_entry.amount) - target_entry.amount) as amountDelta
                FROM transactions existing_transfer INDEXED BY transactions_visible_type_operated_idx
                INNER JOIN transaction_entries source_entry INDEXED BY transaction_entries_live_transaction_account_amount_idx ON
                    ${buildPrimaryLegSql('source_entry', 'existing_transfer', TransactionEntryTypeEnum.CREDIT)}
                    AND source_entry.account_id = existing_transfer.from_account_id
                INNER JOIN transaction_entries target_entry INDEXED BY transaction_entries_live_transaction_account_amount_idx ON
                    ${buildPrimaryLegSql('target_entry', 'existing_transfer', TransactionEntryTypeEnum.DEBIT)}
                    AND target_entry.account_id = existing_transfer.to_account_id
                    AND target_entry.account_id != source_entry.account_id
                INNER JOIN accounts source_account ON source_account.id = source_entry.account_id
                INNER JOIN accounts target_account ON target_account.id = target_entry.account_id
                CROSS JOIN transactions duplicate_tx INDEXED BY transactions_visible_type_operated_idx ON
                    duplicate_tx.type IN ('${TransactionTypeEnum.EXPENSE}', '${TransactionTypeEnum.TRANSFER}')
                    AND duplicate_tx.deleted_at IS NULL
                    AND duplicate_tx.consolidation_parent_transaction_id IS NULL
                    AND duplicate_tx.operated_at BETWEEN existing_transfer.operated_at - ${EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS}
                        AND existing_transfer.operated_at + ${EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS}
                    ${operatedAtScopeSql('duplicate_tx.operated_at')}
                INNER JOIN transaction_entries duplicate_entry INDEXED BY transaction_entries_live_transaction_account_amount_idx ON
                    ${buildPrimaryLegSql('duplicate_entry', 'duplicate_tx', TransactionEntryTypeEnum.CREDIT)}
                    AND duplicate_entry.account_id = source_entry.account_id
                LEFT JOIN transaction_entries duplicate_target_entry INDEXED BY transaction_entries_live_transaction_account_amount_idx ON
                    ${buildPrimaryLegSql('duplicate_target_entry', 'duplicate_tx', TransactionEntryTypeEnum.DEBIT)}
                    AND duplicate_target_entry.account_id = target_entry.account_id
                WHERE existing_transfer.type = '${TransactionTypeEnum.TRANSFER}'
                    AND existing_transfer.deleted_at IS NULL
                    AND existing_transfer.consolidation_parent_transaction_id IS NULL
                    AND (existing_transfer.updated_by IS NULL OR existing_transfer.consolidation_type IS NULL)
                    AND COALESCE(existing_transfer.consolidation_type, '${TransactionConsolidationTypeEnum.TRANSFER_PAIR}') IN (
                        '${TransactionConsolidationTypeEnum.TRANSFER_PAIR}', '${TransactionConsolidationTypeEnum.SAME_BANK_HINTED_FEE_TRANSFER}', ${IBAN_BRIDGE_CONSOLIDATION_TYPES_SQL}
                    )
                    ${operatedAtScopeSql('existing_transfer.operated_at')}
                    AND duplicate_tx.id != existing_transfer.id
                    AND CASE
                        WHEN existing_transfer.consolidation_type IN (${IBAN_BRIDGE_CONSOLIDATION_TYPES_SQL})
                        THEN ${isWithinBridgeToleranceSql('duplicate_entry.amount', 'source_entry.amount')}
                            AND ${isWithinBridgeToleranceSql('duplicate_target_entry.amount', 'target_entry.amount')}
                        ELSE duplicate_entry.amount = source_entry.amount
                    END
                    AND duplicate_tx.consolidation_type IS NULL
                    AND CASE duplicate_tx.type
                        WHEN '${TransactionTypeEnum.EXPENSE}' THEN
                            ${buildIsBankRowSql('duplicate_tx')}
                            AND COALESCE(
                                NULLIF(duplicate_entry.to_iban, '') = NULLIF(target_account.iban, ''),
                                ${buildIsUnknownIbanSql('duplicate_entry.to_iban')}
                                AND (duplicate_entry.category_id IS NULL OR duplicate_entry.category_source != '${CategorySourceEnum.USER}')
                                AND EXISTS (
                                    SELECT 1
                                    FROM mcc_categories
                                    WHERE mcc_categories.id = duplicate_entry.mcc_category_id
                                        AND mcc_categories.mcc_group_id = ${TRANSFER_MCC_GROUP_ID}
                                        AND mcc_categories.mcc NOT IN (${MERCHANT_MCC_CODES_SQL})
                                        AND (mcc_categories.mcc NOT IN (${CASH_MCC_CODES_SQL}) OR target_account.type = '${AccountTypeEnum.CASH}')
                                )
                            )
                        ELSE duplicate_tx.external_source IS NULL AND duplicate_tx.to_account_id = target_entry.account_id
                    END
                    AND NOT EXISTS (
                        SELECT 1
                        FROM transaction_entries other_entry
                        WHERE other_entry.transaction_id = duplicate_entry.transaction_id
                            AND other_entry.deleted_at IS NULL
                            AND other_entry.id != duplicate_entry.id
                            AND NOT ${buildIsFeeSql('other_entry')}
                            AND NOT (
                                duplicate_tx.type = '${TransactionTypeEnum.TRANSFER}'
                                AND other_entry.type = '${TransactionEntryTypeEnum.DEBIT}'
                                AND other_entry.account_id = target_entry.account_id
                                AND (
                                    other_entry.amount IN (source_entry.amount, target_entry.amount)
                                    OR (other_entry.id = duplicate_target_entry.id AND existing_transfer.consolidation_type IN (${IBAN_BRIDGE_CONSOLIDATION_TYPES_SQL}))
                                    OR source_account.instrument_id != target_account.instrument_id
                                )
                            )
                    )
                    AND duplicate_tx.type = ${ACCEPTED_DUPLICATE_TYPE_SQL}
            ), ranked_candidates AS (
                SELECT
                    *,
                    ROW_NUMBER() OVER (PARTITION BY existingTransferId ORDER BY isTargetIban DESC, amountDelta, timeDiff, duplicateTransactionId) as existingTransferRank,
                    ROW_NUMBER() OVER (PARTITION BY duplicateTransactionId ORDER BY isTargetIban DESC, amountDelta, timeDiff, existingTransferId) as duplicateRank
                FROM candidate_rows candidate
                WHERE ${buildNotSeparatedFromMembersSql('candidate.duplicateTransactionId', 'candidate.existingTransferId')}
            )
            SELECT confidenceBucket, existingTransferId, existingTransferTitle, duplicateTransactionId,
                duplicateTransactionTitle, sourceAccountId, targetAccountId, sourceAmount, amount, exchangeRate, timeDiff
            FROM ranked_candidates
            WHERE existingTransferRank = 1 AND duplicateRank = 1
`;
