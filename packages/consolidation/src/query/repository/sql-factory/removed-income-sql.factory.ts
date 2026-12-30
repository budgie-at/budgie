import {
    ExternalSourceEnum,
    PRIVATBANK_STATEMENT_TIME_ID_SINCE,
    TransactionConsolidationTypeEnum,
    TransactionEntryKindEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    TransactionUpdatedByEnum,
    buildIsOwnRowSql
} from '@budgie/contracts';

import { EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS } from '../../../shared/constant/existing-transfer-duplicate-time-window.constant';
import { TRANSFER_MCC_GROUP_ID } from '../../../shared/constant/transfer-mcc-group-id.constant';
import { buildRemovedIncomeMarkerSql } from '../../utils/build-removed-income-marker-sql.util';

const TWIN_DISTANCE_SECONDS = 2 * EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS;

const buildIncomeEntrySql = (alias: string) => `${alias}.deleted_at IS NULL
                AND ${alias}.type = '${TransactionEntryTypeEnum.DEBIT}'
                AND ${alias}.kind = '${TransactionEntryKindEnum.PRIMARY}'`;

const buildTransferMccSql = (alias: string) => `COALESCE(${alias}.mcc_group_id, ${TRANSFER_MCC_GROUP_ID}) = ${TRANSFER_MCC_GROUP_ID}`;

const IS_NEAREST_TRANSFER_SQL = `NOT EXISTS (
                            SELECT 1
                            FROM transactions other_transfer INDEXED BY transactions_visible_type_operated_idx
                            INNER JOIN transaction_entries other_entry INDEXED BY transaction_entries_live_transaction_account_amount_idx ON
                                other_entry.transaction_id = other_transfer.id
                                AND other_entry.original_transaction_id IS NULL
                                AND ${buildIncomeEntrySql('other_entry')}
                                AND other_entry.account_id = target_entry.account_id
                                AND other_entry.amount = target_entry.amount
                            WHERE other_transfer.type = '${TransactionTypeEnum.TRANSFER}'
                                AND other_transfer.deleted_at IS NULL
                                AND other_transfer.consolidation_parent_transaction_id IS NULL AND ${buildIsOwnRowSql('other_transfer')}
                                AND (
                                    other_transfer.consolidation_type IS NULL
                                    OR (
                                        other_transfer.consolidation_type = '${TransactionConsolidationTypeEnum.TRANSFER_PAIR}'
                                        AND other_transfer.updated_by IS NULL
                                        AND NOT EXISTS (
                                            SELECT 1
                                            FROM transactions merged
                                            WHERE merged.consolidation_parent_transaction_id = other_transfer.id
                                                AND merged.type = '${TransactionTypeEnum.INCOME}'
                                                AND merged.deleted_at IS NULL
                                        )
                                    )
                                )
                                AND other_transfer.operated_at BETWEEN removed.operated_at - ${EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS}
                                    AND removed.operated_at + ${EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS}
                                AND (ABS(other_transfer.operated_at - removed.operated_at), other_transfer.id)
                                    < (ABS(existing_transfer.operated_at - removed.operated_at), existing_transfer.id)
                        )`;

const MARKER_SYNC_ID_PREFIX = 'removed-';

const buildMarkerSyncIdSql = (income: string): string => `'${MARKER_SYNC_ID_PREFIX}' || ${income}.sync_id`;

export const HAS_NO_REMOVED_INCOME_SQL = `NOT EXISTS (
                        WITH removed AS MATERIALIZED (
                            SELECT to_account_id, import_fingerprint, external_source, sync_id, operated_at
                            FROM transactions
                            WHERE sync_id GLOB '${MARKER_SYNC_ID_PREFIX}*'
                        )
                        SELECT 1
                        FROM removed
                        WHERE removed.to_account_id = target_entry.account_id
                            AND removed.import_fingerprint = ${buildRemovedIncomeMarkerSql('target_entry.amount')}
                            AND removed.external_source = income_tx.external_source
                            AND removed.sync_id IS NOT ${buildMarkerSyncIdSql('income_tx')}
                            AND ABS(removed.operated_at - existing_transfer.operated_at) < ABS(income_tx.operated_at - existing_transfer.operated_at)
                            AND ${IS_NEAREST_TRANSFER_SQL}
                    )`;

export const INSERT_REMOVED_INCOME_SQL = `
            INSERT INTO transactions (sync_id, sync_zone, type, title, external_source, operated_at, to_account_id, exchange_rate, updated_by, import_fingerprint, deleted_at)
            SELECT ${buildMarkerSyncIdSql('income')}, income.sync_zone, income.type, '', income.external_source, income.operated_at, income.to_account_id, 1, '${TransactionUpdatedByEnum.USER}',
                ${buildRemovedIncomeMarkerSql('entry.amount')}, unixepoch()
            FROM transactions income
            INNER JOIN transaction_entries entry ON
                entry.transaction_id = income.id
                AND entry.original_transaction_id IS NULL
                AND ${buildIncomeEntrySql('entry')}
                AND entry.account_id = income.to_account_id
            LEFT JOIN mcc_categories mcc ON mcc.id = entry.mcc_category_id
            WHERE income.id = ?
                AND income.type = '${TransactionTypeEnum.INCOME}'
                AND income.deleted_at IS NULL
                AND income.sync_id IS NOT NULL
                AND NOT EXISTS (SELECT 1 FROM transactions marker WHERE marker.sync_id = ${buildMarkerSyncIdSql('income')})
                AND (
                    income.external_source = '${ExternalSourceEnum.MONOBANK}'
                    OR (income.external_source = '${ExternalSourceEnum.PRIVATBANK}' AND income.created_at >= unixepoch('${PRIVATBANK_STATEMENT_TIME_ID_SINCE}'))
                )
                AND ${buildTransferMccSql('mcc')}
                AND NOT EXISTS (
                    SELECT 1
                    FROM transactions twin INDEXED BY transactions_operated_at_idx
                    INNER JOIN transaction_entries twin_entry ON
                        (twin_entry.transaction_id = twin.id OR twin_entry.original_transaction_id = twin.id)
                        AND ${buildIncomeEntrySql('twin_entry')}
                        AND twin_entry.account_id = entry.account_id
                        AND twin_entry.amount = entry.amount
                    LEFT JOIN mcc_categories twin_mcc ON twin_mcc.id = twin_entry.mcc_category_id
                    WHERE twin.deleted_at IS NULL
                        AND twin.id != income.id
                        AND twin.type = income.type
                        AND twin.external_source = income.external_source
                        AND ${buildTransferMccSql('twin_mcc')}
                        AND twin.operated_at BETWEEN income.operated_at - ${TWIN_DISTANCE_SECONDS}
                            AND income.operated_at + ${TWIN_DISTANCE_SECONDS}
                )
            LIMIT 1
`;

export const DELETE_RETURNED_INCOME_SQL = `
            DELETE FROM transactions
            WHERE id IN (
                SELECT removed.id
                FROM transactions income NOT INDEXED
                INNER JOIN transactions removed INDEXED BY transactions_sync_id_idx ON
                    removed.sync_id = ${buildMarkerSyncIdSql('income')}
                    AND removed.to_account_id = income.to_account_id
                    AND ABS(removed.operated_at - income.operated_at) <= ${EXISTING_TRANSFER_DUPLICATE_TIME_WINDOW_SECONDS}
                WHERE income.id = ?
            )
`;
