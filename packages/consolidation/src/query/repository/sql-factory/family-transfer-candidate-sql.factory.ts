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

const buildLiveLineSql = (alias: string): string =>
    `${alias}.transaction_id = mine.id AND ${alias}.deleted_at IS NULL AND ${alias}.original_transaction_id IS NULL
        AND ${alias}.kind = '${TransactionEntryKindEnum.PRIMARY}' AND ${alias}.type <> '${TransactionEntryTypeEnum.FEE}'`;

export const buildFamilyTransferCandidatesSql = (scope: ConsolidationScanScopeInterface | null): string => `
    SELECT mine.id
    FROM transaction_entries entry
    INNER JOIN transactions mine ON ${buildLiveLineSql('entry')}
    WHERE entry.to_iban <> '' AND entry.to_iban IN (
            SELECT iban FROM accounts family_account WHERE deleted_at IS NULL AND NOT (${buildIsOwnRowSql('family_account')})
        )
        AND (entry.category_id IS NULL OR entry.category_source IN ('${CategorySourceEnum.MCC_DEFAULT}', '${CategorySourceEnum.AI}'))
        AND NOT EXISTS (SELECT 1 FROM transaction_entries other WHERE other.id <> entry.id AND ${buildLiveLineSql('other')})
        AND NOT EXISTS (SELECT 1 FROM accounts own WHERE own.iban = entry.to_iban AND own.deleted_at IS NULL AND ${buildIsOwnRowSql('own')})
        AND mine.deleted_at IS NULL
        AND mine.consolidation_parent_transaction_id IS NULL AND ${buildIsOwnRowSql('mine')}
        AND mine.consolidation_type IS NULL
        AND mine.updated_by IS NULL
        AND mine.type IN ('${TransactionTypeEnum.EXPENSE}', '${TransactionTypeEnum.INCOME}')
        AND NOT ${buildBlockingRejectedGroupMemberSql('mine.id')}
        ${buildConsolidationScanScopeSql(scope, 'mine.operated_at', TRANSFER_PAIR_TIME_WINDOW_SECONDS)}
`;
