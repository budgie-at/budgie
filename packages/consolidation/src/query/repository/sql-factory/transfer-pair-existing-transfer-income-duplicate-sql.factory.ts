import {
    AccountTypeEnum,
    buildNotSeparatedFromMembersSql,
    CategorySourceEnum,
    ExternalSourceEnum,
    REFUND_TITLE_PREFIXES,
    TransactionConsolidationTypeEnum,
    TransactionEntryKindEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum
} from '@budgie/contracts';

import { ARCHIVED_SOURCE_EXPENSE_DUPLICATE_BUCKET } from '../../../shared/constant/archived-source-expense-duplicate-bucket.constant';
import { EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS } from '../../../shared/constant/existing-transfer-duplicate-time-window.constant';
import { TRANSFER_MCC_GROUP_ID } from '../../../shared/constant/transfer-mcc-group-id.constant';
import { buildPrefixLikeSql } from '../../../shared/utils/build-prefix-like-sql.util';
import { buildIsBankRowSql } from '../../utils/build-is-bank-row-sql.util';
import { buildIsUnknownIbanSql } from '../../utils/build-is-unknown-iban-sql.util';
import { operatedAtScopeSql } from '../../utils/operated-at-scope-sql.util';
import { scopedSql } from '../../utils/scoped-sql.util';

import { EXISTING_TRANSFER_LEGACY_CSV_DUPLICATE_CANDIDATES_SQL } from './transfer-pair-existing-transfer-legacy-csv-duplicate-sql.factory';

const APPROXIMATE_TARGET_AMOUNT_MAX_DELTA = 100_000_000;
const APPROXIMATE_TARGET_AMOUNT_MAX_DELTA_RATIO = 0.005;

const buildHasMemberSql = (condition: string): string =>
    `EXISTS (SELECT 1 FROM transactions member WHERE member.consolidation_parent_transaction_id = existing_transfer.id AND member.deleted_at IS NULL AND ${condition})`;

export const EXISTING_TRANSFER_INCOME_DUPLICATE_CANDIDATES_SQL = scopedSql`
            WITH candidate_rows AS MATERIALIZED (
                SELECT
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
                    AND income_tx.consolidation_parent_transaction_id IS NULL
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
                WHERE existing_transfer.type = '${TransactionTypeEnum.TRANSFER}' AND existing_transfer.deleted_at IS NULL
                    AND existing_transfer.consolidation_parent_transaction_id IS NULL AND source_account.id != target_account.id
                    AND COALESCE(existing_transfer.consolidation_type, '${TransactionConsolidationTypeEnum.TRANSFER_PAIR}') = '${TransactionConsolidationTypeEnum.TRANSFER_PAIR}'
                    AND existing_transfer.from_account_id IS NOT NULL AND existing_transfer.to_account_id IS NOT NULL
                    ${operatedAtScopeSql('existing_transfer.operated_at')}
                    AND (
                        income_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID} OR (
                            income_entry.mcc_category_id IS NULL AND (income_entry.category_id IS NULL OR income_entry.category_source = '${CategorySourceEnum.AI}') AND ${buildIsBankRowSql('income_tx')}
                            AND NOT ${buildPrefixLikeSql('income_tx.title', [...REFUND_TITLE_PREFIXES.auto, ...REFUND_TITLE_PREFIXES.rejectedPaymentPrincipal, ...REFUND_TITLE_PREFIXES.rejectedPaymentFee])}
                            AND COALESCE(NULLIF(income_entry.to_iban, '') = NULLIF(source_account.iban, ''), ${buildIsUnknownIbanSql('income_entry.to_iban')})
                            AND ${buildHasMemberSql(`member.type = '${TransactionTypeEnum.TRANSFER}' AND member.external_source IS NULL AND member.consolidation_type IS NULL`)}
                        )
                    )
                    AND NOT EXISTS (SELECT 1 FROM transaction_entries other_entry WHERE other_entry.transaction_id = income_entry.transaction_id AND other_entry.deleted_at IS NULL AND other_entry.id != income_entry.id AND other_entry.type = income_entry.type)
                    AND NOT ${buildHasMemberSql(`existing_transfer.consolidation_type IS NOT NULL AND member.type = '${TransactionTypeEnum.INCOME}' AND ${buildIsBankRowSql('member')} AND member.external_source = income_tx.external_source`)}
                UNION ALL
                SELECT
                    'AUTO_EXISTING_TRANSFER_INACTIVE_TARGET_INCOME_DUPLICATE' as confidenceBucket,
                    existing_transfer.id as existingTransferId,
                    existing_transfer.title as existingTransferTitle,
                    income_tx.id as duplicateTransactionId,
                    income_tx.title as duplicateTransactionTitle,
                    source_account.id as sourceAccountId,
                    source_account.title as sourceAccountTitle,
                    income_account.id as targetAccountId,
                    income_account.title as targetAccountTitle,
                    target_entry.id as existingTransferTargetEntryId,
                    source_entry.amount as sourceAmount,
                    target_entry.amount as existingTransferTargetAmount,
                    income_entry.amount as amount,
                    CASE WHEN source_account.instrument_id != income_account.instrument_id THEN source_entry.amount * 1.0 / income_entry.amount ELSE 1 END as exchangeRate,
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
                    AND target_account.is_active = 0
                CROSS JOIN transactions income_tx INDEXED BY transactions_visible_type_operated_idx
                    ON income_tx.type = '${TransactionTypeEnum.INCOME}'
                    AND income_tx.external_source IN ('${ExternalSourceEnum.PRIVATBANK}', '${ExternalSourceEnum.MONOBANK}')
                    AND income_tx.deleted_at IS NULL
                    AND income_tx.consolidation_parent_transaction_id IS NULL
                    AND income_tx.operated_at BETWEEN existing_transfer.operated_at - ${EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS}
                        AND existing_transfer.operated_at + ${EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS}
                INNER JOIN transaction_entries income_entry INDEXED BY transaction_entries_live_transaction_account_amount_idx ON
                    income_entry.transaction_id = income_tx.id
                    AND income_entry.deleted_at IS NULL
                    AND income_entry.original_transaction_id IS NULL
                    AND income_entry.type = '${TransactionEntryTypeEnum.DEBIT}'
                    AND income_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                    AND income_entry.amount > 0
                    AND income_entry.amount = target_entry.amount
                INNER JOIN accounts income_account ON
                    income_account.id = income_entry.account_id
                    AND income_account.deleted_at IS NULL
                    AND income_account.type = '${AccountTypeEnum.BANK_SYNC}'
                    AND income_account.is_active = 1
                    AND income_account.instrument_id = target_account.instrument_id
                LEFT JOIN mcc_categories income_mcc ON income_mcc.id = income_entry.mcc_category_id
                WHERE existing_transfer.type = '${TransactionTypeEnum.TRANSFER}'
                    AND existing_transfer.external_source = '${ExternalSourceEnum.MONOBANK}'
                    AND existing_transfer.deleted_at IS NULL
                    AND existing_transfer.consolidation_parent_transaction_id IS NULL
                    AND COALESCE(existing_transfer.consolidation_type, '${TransactionConsolidationTypeEnum.TRANSFER_PAIR}') = '${TransactionConsolidationTypeEnum.TRANSFER_PAIR}'
                    AND existing_transfer.from_account_id IS NOT NULL
                    AND existing_transfer.to_account_id IS NOT NULL
                    ${operatedAtScopeSql('existing_transfer.operated_at')}
                    AND source_account.id != target_account.id
                    AND income_account.id != target_account.id
                    AND income_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID}
                UNION ALL
                ${EXISTING_TRANSFER_LEGACY_CSV_DUPLICATE_CANDIDATES_SQL}
                UNION ALL
                SELECT
                    'AUTO_EXISTING_TRANSFER_APPROXIMATE_INCOME_DUPLICATE' as confidenceBucket,
                    existing_transfer.id as existingTransferId,
                    existing_transfer.title as existingTransferTitle,
                    income_tx.id as duplicateTransactionId,
                    income_tx.title as duplicateTransactionTitle,
                    source_account.id as sourceAccountId,
                    source_account.title as sourceAccountTitle,
                    income_account.id as targetAccountId,
                    income_account.title as targetAccountTitle,
                    target_entry.id as existingTransferTargetEntryId,
                    source_entry.amount as sourceAmount,
                    target_entry.amount as existingTransferTargetAmount,
                    income_entry.amount as amount,
                    source_entry.amount * 1.0 / income_entry.amount as exchangeRate,
                    ABS(income_entry.amount - target_entry.amount) as amountDelta,
                    ABS(income_tx.operated_at - existing_transfer.operated_at) as timeDiff
                FROM transactions existing_transfer INDEXED BY transactions_visible_type_operated_idx
                INNER JOIN transaction_entries source_entry INDEXED BY transaction_entries_live_transaction_account_amount_idx ON
                    source_entry.transaction_id = existing_transfer.id
                    AND source_entry.deleted_at IS NULL
                    AND source_entry.original_transaction_id IS NULL
                    AND source_entry.type = '${TransactionEntryTypeEnum.CREDIT}'
                    AND source_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                    AND source_entry.amount > 0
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
                    AND target_account.is_active = 0
                CROSS JOIN transactions income_tx INDEXED BY transactions_visible_type_operated_idx
                    ON income_tx.type = '${TransactionTypeEnum.INCOME}'
                    AND income_tx.external_source = '${ExternalSourceEnum.PRIVATBANK}'
                    AND income_tx.deleted_at IS NULL
                    AND income_tx.consolidation_parent_transaction_id IS NULL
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
                    AND ABS(income_entry.amount - target_entry.amount) <= ${APPROXIMATE_TARGET_AMOUNT_MAX_DELTA}
                    AND ABS(income_entry.amount - ROUND(source_entry.amount / existing_transfer.exchange_rate)) <= ${APPROXIMATE_TARGET_AMOUNT_MAX_DELTA}
                    AND ABS(income_entry.amount - target_entry.amount) <= income_entry.amount * ${APPROXIMATE_TARGET_AMOUNT_MAX_DELTA_RATIO}
                    AND ABS(income_entry.amount - ROUND(source_entry.amount / existing_transfer.exchange_rate)) <= income_entry.amount * ${APPROXIMATE_TARGET_AMOUNT_MAX_DELTA_RATIO}
                INNER JOIN accounts income_account ON
                    income_account.id = income_entry.account_id
                    AND income_account.deleted_at IS NULL
                    AND income_account.type = '${AccountTypeEnum.BANK_SYNC}'
                    AND income_account.is_active = 1
                    AND income_account.instrument_id = target_account.instrument_id
                LEFT JOIN mcc_categories income_mcc ON income_mcc.id = income_entry.mcc_category_id
                WHERE existing_transfer.type = '${TransactionTypeEnum.TRANSFER}'
                    AND existing_transfer.external_source = '${ExternalSourceEnum.MONOBANK}'
                    AND existing_transfer.deleted_at IS NULL
                    AND existing_transfer.consolidation_parent_transaction_id IS NULL
                    AND (
                        existing_transfer.consolidation_type IS NULL
                        OR existing_transfer.consolidation_type = '${TransactionConsolidationTypeEnum.TRANSFER_PAIR}'
                    )
                    AND existing_transfer.from_account_id IS NOT NULL
                    AND existing_transfer.to_account_id IS NOT NULL
                    AND existing_transfer.exchange_rate > 0
                    ${operatedAtScopeSql('existing_transfer.operated_at')}
                    AND source_account.id != target_account.id
                    AND source_account.instrument_id != income_account.instrument_id
                    AND income_account.id != target_account.id
                    AND income_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID}
            ), ranked_candidates AS (
                SELECT
                    *,
                    ROW_NUMBER() OVER (
                        PARTITION BY existingTransferId
                        ORDER BY
                            confidenceBucket = '${ARCHIVED_SOURCE_EXPENSE_DUPLICATE_BUCKET}',
                            amountDelta,
                            timeDiff,
                            duplicateTransactionId
                    ) as existingTransferRank,
                    ROW_NUMBER() OVER (
                        PARTITION BY duplicateTransactionId
                        ORDER BY
                            confidenceBucket = '${ARCHIVED_SOURCE_EXPENSE_DUPLICATE_BUCKET}',
                            amountDelta,
                            timeDiff,
                            existingTransferId
                    ) as duplicateRank,
                    COUNT(*) OVER (PARTITION BY existingTransferId) as existingTransferCandidateCount,
                    COUNT(*) OVER (PARTITION BY duplicateTransactionId) as duplicateCandidateCount
                FROM candidate_rows candidate
                WHERE ${buildNotSeparatedFromMembersSql('candidate.duplicateTransactionId', 'candidate.existingTransferId')}
            )
            SELECT confidenceBucket, existingTransferId, existingTransferTitle, duplicateTransactionId, duplicateTransactionTitle,
                sourceAccountId, targetAccountId, sourceAmount, amount, exchangeRate, timeDiff
            FROM ranked_candidates
            WHERE existingTransferRank = 1 AND duplicateRank = 1
                AND (
                    confidenceBucket != '${ARCHIVED_SOURCE_EXPENSE_DUPLICATE_BUCKET}'
                    OR (existingTransferCandidateCount = 1 AND duplicateCandidateCount = 1)
                )
`;
