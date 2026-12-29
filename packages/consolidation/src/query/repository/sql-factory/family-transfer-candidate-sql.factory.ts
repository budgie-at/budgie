import {
    CategorySourceEnum,
    TRANSFER_PAIR_TIME_WINDOW_SECONDS,
    TransactionEntryKindEnum,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    buildBlockingRejectedGroupMemberSql,
    buildIsOwnRowSql
} from '@budgie/contracts';

import { buildConsolidationScanScopeSql } from '../../utils/build-consolidation-scan-scope-sql.util';

import type { ConsolidationScanScopeInterface } from '@budgie/contracts';

export const buildFamilyTransferCandidatesSql = (scope: ConsolidationScanScopeInterface | null): string => `
    WITH family_accounts AS MATERIALIZED (
        SELECT id, iban FROM accounts family_account WHERE deleted_at IS NULL AND NOT (${buildIsOwnRowSql('family_account')})
    )
    SELECT mine.id
    FROM transactions mine
    INNER JOIN transaction_entries entry ON entry.transaction_id = mine.id AND entry.deleted_at IS NULL AND entry.original_transaction_id IS NULL
        AND entry.kind = '${TransactionEntryKindEnum.PRIMARY}' AND entry.type <> '${TransactionEntryTypeEnum.FEE}'
    INNER JOIN accounts account ON account.id = entry.account_id
    WHERE EXISTS (SELECT 1 FROM family_accounts)
        AND mine.deleted_at IS NULL
        AND mine.consolidation_parent_transaction_id IS NULL AND ${buildIsOwnRowSql('mine')}
        AND mine.consolidation_type IS NULL
        AND mine.updated_by IS NULL
        AND mine.type IN ('${TransactionTypeEnum.EXPENSE}', '${TransactionTypeEnum.INCOME}')
        AND NOT ${buildBlockingRejectedGroupMemberSql('mine.id')}
        ${buildConsolidationScanScopeSql(scope, 'mine.operated_at', TRANSFER_PAIR_TIME_WINDOW_SECONDS)}
    GROUP BY mine.id
    HAVING COUNT(*) = 1
        AND (entry.category_id IS NULL OR entry.category_source IN ('${CategorySourceEnum.MCC_DEFAULT}', '${CategorySourceEnum.AI}'))
        AND NOT EXISTS (SELECT 1 FROM accounts own WHERE own.iban = entry.to_iban AND own.deleted_at IS NULL AND ${buildIsOwnRowSql('own')})
        AND (
            entry.to_iban IN (SELECT iban FROM family_accounts WHERE iban <> '')
            OR EXISTS (
                SELECT 1 FROM transaction_entries theirs
                INNER JOIN transactions payment ON payment.id = theirs.transaction_id
                WHERE theirs.account_id IN (SELECT id FROM family_accounts)
                    AND theirs.to_iban = account.iban AND account.iban <> ''
                    AND theirs.type <> entry.type
                    AND theirs.amount = entry.amount
                    AND theirs.deleted_at IS NULL
                    AND payment.deleted_at IS NULL
                    AND payment.operated_at BETWEEN mine.operated_at - ${TRANSFER_PAIR_TIME_WINDOW_SECONDS} AND mine.operated_at + ${TRANSFER_PAIR_TIME_WINDOW_SECONDS}
            )
        )
`;
