import { CategorySourceEnum, REFUND_TITLE_PREFIXES, TransactionTypeEnum } from '@budgie/contracts';

import { TRANSFER_MCC_GROUP_ID } from '../../../shared/constant/transfer-mcc-group-id.constant';
import { buildPrefixLikeSql } from '../../../shared/utils/build-prefix-like-sql.util';
import { buildIsBankRowSql } from '../../utils/build-is-bank-row-sql.util';
import { buildIsUnknownIbanSql } from '../../utils/build-is-unknown-iban-sql.util';

const REFUND_PREFIXES = [
    ...REFUND_TITLE_PREFIXES.review,
    ...REFUND_TITLE_PREFIXES.rejectedPaymentPrincipal,
    ...REFUND_TITLE_PREFIXES.rejectedPaymentFee
];

const buildHasMemberSql = (condition: string): string => `EXISTS (
                        SELECT 1
                        FROM transactions member
                        WHERE member.consolidation_parent_transaction_id = existing_transfer.id
                            AND member.deleted_at IS NULL
                            AND ${condition}
                    )`;

const HAS_MANUAL_TRANSFER_SQL = buildHasMemberSql(
    `member.type = '${TransactionTypeEnum.TRANSFER}' AND member.external_source IS NULL AND member.consolidation_type IS NULL`
);

const HAS_INCOME_FROM_SAME_BANK_SQL = buildHasMemberSql(
    `member.type = '${TransactionTypeEnum.INCOME}' AND ${buildIsBankRowSql('member')} AND member.external_source = income_tx.external_source`
);

export const EXISTING_TRANSFER_INCOME_GUARD_SQL = `(
                        income_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID}
                        OR (
                            ${buildIsBankRowSql('income_tx')}
                            AND NOT ${buildPrefixLikeSql('income_tx.title', REFUND_PREFIXES)}
                            AND COALESCE(
                                NULLIF(income_entry.to_iban, '') = NULLIF(source_account.iban, ''),
                                ${buildIsUnknownIbanSql('income_entry.to_iban')}
                                AND income_entry.mcc_category_id IS NULL
                                AND (income_entry.category_id IS NULL OR income_entry.category_source = '${CategorySourceEnum.AI}')
                            )
                            AND ${HAS_MANUAL_TRANSFER_SQL}
                        )
                    )
                    AND NOT EXISTS (
                        SELECT 1
                        FROM transaction_entries other_entry
                        WHERE other_entry.transaction_id = income_entry.transaction_id
                            AND other_entry.deleted_at IS NULL
                            AND other_entry.id != income_entry.id
                            AND other_entry.type = income_entry.type
                    )
                    AND (existing_transfer.consolidation_type IS NULL OR NOT ${HAS_INCOME_FROM_SAME_BANK_SQL})`;
