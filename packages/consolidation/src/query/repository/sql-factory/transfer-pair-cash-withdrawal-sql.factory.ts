import {
    ATM_CASH_WITHDRAWAL_MCC,
    ATM_CASH_WITHDRAWAL_TITLE_PREFIXES,
    CategorySourceEnum,
    ExternalSourceEnum,
    TransactionConsolidationTypeEnum,
    TransactionEntryKindEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    buildNotRejectedMembersSql
} from '@budgie/contracts';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { buildPrefixLikeSql } from '../../../shared/utils/build-prefix-like-sql.util';
import { buildConsolidationScanScopeSql } from '../../utils/build-consolidation-scan-scope-sql.util';

import type { ConsolidationScanScopeInterface } from '@budgie/contracts';

const MAX_SCOPED_TRANSACTION_IDS = 500;
const ERSTE_ATM_TITLE_PREFIX = 'AUTOMAT';
const ERSTE_ATM_WITHDRAWAL_TITLE_GLOB = `${ERSTE_ATM_TITLE_PREFIX} [0-9]* K[0-9]* *`;
const ERSTE_ATM_TERMINAL_TOKENS_SQL = `substr(expense_tx.title, ${ERSTE_ATM_TITLE_PREFIX.length + 2})`;
const ERSTE_ATM_CARD_PREFIX_SQL = `substr(${ERSTE_ATM_TERMINAL_TOKENS_SQL}, instr(${ERSTE_ATM_TERMINAL_TOKENS_SQL}, ' ') + 1, 1)`;
const ERSTE_ATM_CARD_TOKENS_SQL = `substr(${ERSTE_ATM_TERMINAL_TOKENS_SQL}, instr(${ERSTE_ATM_TERMINAL_TOKENS_SQL}, ' ') + 2)`;

const ATM_TITLE_PREFIXES = Object.values(ATM_CASH_WITHDRAWAL_TITLE_PREFIXES).flat();

const ATM_TITLE_SUPERSET_PATTERN = new RegExp(`^(?:${[ERSTE_ATM_TITLE_PREFIX, ...ATM_TITLE_PREFIXES].join('|')}) `, 'iu');

const ATM_TITLE_PREFIX_SQL = buildPrefixLikeSql(
    `(expense_tx.title || ' ')`,
    ATM_TITLE_PREFIXES.flatMap(prefix => [
        prefix,
        prefix.toLocaleUpperCase(),
        `${prefix.charAt(0).toLocaleUpperCase()}${prefix.slice(1)}`
    ]).map(prefix => `${prefix} `)
);

export const isLikelyAtmCashWithdrawalTitle = (title: string): boolean => ATM_TITLE_SUPERSET_PATTERN.test(`${title} `);

const buildFirstTokenSql = (tokensSql: string): string => `substr(${tokensSql}, 1, instr(${tokensSql}, ' ') - 1)`;

const buildTransactionIdsConditionSql = (transactionIds?: readonly number[]): string => {
    if (!isDefined(transactionIds)) {
        return '';
    }

    if (!isNotEmptyArray(transactionIds)) {
        return 'AND 0 = 1';
    }

    return `AND expense_tx.id IN (${transactionIds.join(',')})`;
};

export const buildAtmMccTransactionIdsSql = (transactionIds: readonly number[]): string =>
    `SELECT transaction_id AS id FROM transaction_entries WHERE mcc_category_id IN (SELECT id FROM mcc_categories WHERE mcc = '${ATM_CASH_WITHDRAWAL_MCC}') ${transactionIds.length <= MAX_SCOPED_TRANSACTION_IDS ? `AND transaction_id IN (${transactionIds.join(',')})` : ''}`;

const buildCandidatesSql = (scope: ConsolidationScanScopeInterface | null, conditionSql: string): string => `
            WITH active_cash_accounts AS (
                SELECT
                    cash_account.id,
                    cash_account.title,
                    cash_account.instrument_id,
                    cash_account.created_at
                FROM accounts cash_account
                WHERE cash_account.deleted_at IS NULL
                    AND cash_account.is_active = 1
                    AND cash_account.type = 'CASH'
            ),
            cash_account_counts AS (
                SELECT
                    instrument_id,
                    COUNT(*) as cashAccountCount
                FROM active_cash_accounts
                GROUP BY instrument_id
            )
            SELECT
                'AUTO_ATM_CASH_WITHDRAWAL' as confidenceBucket,
                expense_tx.id as transactionId,
                expense_tx.title as transactionTitle,
                expense_tx.operated_at as operatedAt,
                expense_entry.id as entryId,
                source_account.id as sourceAccountId,
                target_cash_account.id as targetCashAccountId,
                source_instrument.code as currency,
                expense_entry.amount as amount
            FROM transaction_entries expense_entry
            INNER JOIN transactions expense_tx ON
                expense_entry.transaction_id = expense_tx.id
                AND expense_tx.type = '${TransactionTypeEnum.EXPENSE}'
                AND expense_tx.deleted_at IS NULL
                AND expense_tx.consolidation_parent_transaction_id IS NULL
                AND expense_tx.consolidation_type IS NOT '${TransactionConsolidationTypeEnum.REFUND}'
            INNER JOIN accounts source_account ON
                source_account.id = expense_entry.account_id
                AND source_account.deleted_at IS NULL
                AND source_account.type != 'CASH'
            INNER JOIN instruments source_instrument ON source_instrument.id = source_account.instrument_id
            LEFT JOIN mcc_categories expense_mcc ON expense_mcc.id = expense_entry.mcc_category_id
            INNER JOIN cash_account_counts ON
                cash_account_counts.instrument_id = source_account.instrument_id
                AND cash_account_counts.cashAccountCount = 1
            INNER JOIN active_cash_accounts target_cash_account ON
                target_cash_account.instrument_id = source_account.instrument_id
            WHERE expense_entry.deleted_at IS NULL
                AND expense_entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
                AND expense_entry.type = '${TransactionEntryTypeEnum.CREDIT}'
                AND expense_entry.amount > 0
                AND expense_entry.original_transaction_id IS NULL
                AND (
                    expense_mcc.mcc = '${ATM_CASH_WITHDRAWAL_MCC}'
                    OR (
                        expense_entry.mcc_category_id IS NULL
                        AND ${ATM_TITLE_PREFIX_SQL}
                    )
                    OR (
                        expense_entry.mcc_category_id IS NULL
                        AND expense_tx.external_source = '${ExternalSourceEnum.ERSTE}'
                        AND expense_tx.title GLOB '${ERSTE_ATM_WITHDRAWAL_TITLE_GLOB}'
                        AND length(${buildFirstTokenSql(ERSTE_ATM_TERMINAL_TOKENS_SQL)}) > 0
                        AND ${buildFirstTokenSql(ERSTE_ATM_TERMINAL_TOKENS_SQL)} NOT GLOB '*[^0-9]*'
                        AND ${ERSTE_ATM_CARD_PREFIX_SQL} = 'K'
                        AND length(${buildFirstTokenSql(ERSTE_ATM_CARD_TOKENS_SQL)}) > 0
                        AND ${buildFirstTokenSql(ERSTE_ATM_CARD_TOKENS_SQL)} NOT GLOB '*[^0-9]*'
                    )
                )
                ${conditionSql}
                ${buildConsolidationScanScopeSql(scope, 'expense_tx.operated_at')}
                AND ${buildNotRejectedMembersSql(['expense_tx.id'])}
                AND NOT EXISTS (SELECT 1 FROM transaction_rejected_groups separated_withdrawal WHERE separated_withdrawal.transaction_id = expense_tx.id AND json_array_length(separated_withdrawal.member_sync_ids) = 1)
        `;

export const buildAtmCashWithdrawalCandidatesSql = (
    scope: ConsolidationScanScopeInterface | null,
    transactionIds?: readonly number[]
): string => buildCandidatesSql(scope, buildTransactionIdsConditionSql(transactionIds));

export const buildAutoAtmCashWithdrawalCandidatesSql = (scope: ConsolidationScanScopeInterface | null): string => {
    const scopedTransactionIdsSql =
        isDefined(scope) && isNotEmptyArray(scope.transactionIds) && scope.transactionIds.length <= MAX_SCOPED_TRANSACTION_IDS
            ? buildTransactionIdsConditionSql(scope.transactionIds)
            : '';

    return buildCandidatesSql(
        scope,
        `AND expense_tx.operated_at >= target_cash_account.created_at
                AND (
                    expense_entry.category_id IS NULL
                    OR expense_entry.category_source IN ('${CategorySourceEnum.AI}', '${CategorySourceEnum.MCC_DEFAULT}')
                )
                ${scopedTransactionIdsSql}`
    );
};
