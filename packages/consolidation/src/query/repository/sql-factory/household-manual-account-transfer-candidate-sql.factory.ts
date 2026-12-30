import {
    buildBlockingRejectedGroupMemberSql,
    HOUSEHOLD_SYNC_ZONE,
    TransactionEntryKindEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    buildIsOwnRowSql
} from '@budgie/contracts';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { buildConsolidationScanScopeSql } from '../../utils/build-consolidation-scan-scope-sql.util';

import type { ConsolidationScanScopeInterface } from '@budgie/contracts';

const MAX_SCOPED_TRANSACTION_IDS = 500;

export const buildHouseholdManualAccountTransferCandidatesSql = (scope: ConsolidationScanScopeInterface | null): string => {
    const scopedTransactionIdsSql =
        isDefined(scope) && isNotEmptyArray(scope.transactionIds) && scope.transactionIds.length <= MAX_SCOPED_TRANSACTION_IDS
            ? `AND source.id IN (${scope.transactionIds.join(',')})`
            : '';

    return `
    SELECT entry.transaction_id AS transactionId, target.id AS targetAccountId
    FROM transaction_entries entry
    INNER JOIN transactions source ON source.id = entry.transaction_id
    INNER JOIN accounts source_account ON source_account.id = entry.account_id AND source_account.deleted_at IS NULL
    INNER JOIN accounts target ON target.iban = entry.to_iban
    WHERE entry.deleted_at IS NULL
        AND entry.original_transaction_id IS NULL
        AND entry.kind = '${TransactionEntryKindEnum.PRIMARY}'
        AND entry.amount > 0
        AND entry.type = CASE source.type WHEN '${TransactionTypeEnum.EXPENSE}' THEN '${TransactionEntryTypeEnum.CREDIT}' ELSE '${TransactionEntryTypeEnum.DEBIT}' END
        AND entry.to_iban IS NOT NULL
        AND entry.to_iban != ''
        AND source.deleted_at IS NULL
        AND source.consolidation_parent_transaction_id IS NULL AND ${buildIsOwnRowSql('source')}
        AND source.consolidation_type IS NULL
        AND NOT ${buildBlockingRejectedGroupMemberSql('source.id')}
        AND source.type IN ('${TransactionTypeEnum.EXPENSE}', '${TransactionTypeEnum.INCOME}')
        AND target.deleted_at IS NULL
        AND target.is_active = 1
        AND target.sync_zone = '${HOUSEHOLD_SYNC_ZONE}'
        AND target.integration_id IS NULL
        AND (target.external_source IS NULL OR target.external_source = '')
        AND target.id != entry.account_id
        AND NOT EXISTS (
            SELECT 1 FROM accounts rival
            WHERE rival.iban = entry.to_iban AND rival.deleted_at IS NULL AND rival.is_active = 1 AND rival.id != target.id
        )
        ${scopedTransactionIdsSql}
        ${buildConsolidationScanScopeSql(scope, 'source.operated_at')}
`;
};
