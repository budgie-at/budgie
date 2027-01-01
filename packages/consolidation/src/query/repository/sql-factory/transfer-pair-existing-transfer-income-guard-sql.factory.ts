import {
    CategorySourceEnum,
    REFUND_TITLE_PREFIXES,
    TransactionEntryTypeEnum,
    TransactionTypeEnum,
    UNTRACKED_OWN_ACCOUNT_EXTERNAL_ID
} from '@budgie/contracts';

import { TRANSFER_MCC_GROUP_ID } from '../../../shared/constant/transfer-mcc-group-id.constant';
import { buildPrefixLikeSql } from '../../../shared/utils/build-prefix-like-sql.util';
import { buildIsBankRowSql } from '../../utils/build-is-bank-row-sql.util';
import { buildIsUnknownIbanSql } from '../../utils/build-is-unknown-iban-sql.util';

const REFUND_PREFIXES = [
    ...REFUND_TITLE_PREFIXES.review,
    ...REFUND_TITLE_PREFIXES.rejectedPaymentPrincipal,
    ...REFUND_TITLE_PREFIXES.rejectedPaymentFee
];

export const IS_REFUND_INCOME_SQL = buildPrefixLikeSql('income_tx.title', REFUND_PREFIXES);

const HAS_MANUAL_TRANSFER_SQL = `EXISTS (
                        SELECT 1
                        FROM transactions member
                        WHERE member.consolidation_parent_transaction_id = existing_transfer.id
                            AND member.deleted_at IS NULL
                            AND member.type = '${TransactionTypeEnum.TRANSFER}'
                            AND member.external_source IS NULL
                            AND member.consolidation_type IS NULL
                    )`;

export const EXISTING_TRANSFER_INCOME_GUARD_SQL = `(
                        income_mcc.mcc_group_id = ${TRANSFER_MCC_GROUP_ID}
                        OR (
                            ${buildIsBankRowSql('income_tx')}
                            AND NOT ${IS_REFUND_INCOME_SQL}
                            AND COALESCE(
                                NULLIF(income_entry.to_iban, '') = NULLIF(source_account.iban, ''),
                                ${buildIsUnknownIbanSql('income_entry.to_iban')}
                                AND income_entry.mcc_category_id IS NULL
                                AND (income_entry.category_id IS NULL OR income_entry.category_source = '${CategorySourceEnum.AI}')
                            )
                            AND ${HAS_MANUAL_TRANSFER_SQL}
                        )
                    )
                    AND (target_entry.external_id IS NULL OR NULLIF(income_tx.external_id, '') IN (target_entry.external_id, existing_transfer.external_id)
                        OR existing_transfer.external_source IS NOT income_tx.external_source)
                    AND NOT EXISTS (
                        SELECT 1
                        FROM transaction_entries other_entry
                        WHERE other_entry.transaction_id = income_entry.transaction_id
                            AND other_entry.deleted_at IS NULL
                            AND other_entry.id != income_entry.id
                            AND other_entry.type = income_entry.type
                    )`;

export const HAS_NO_OTHER_TRANSFER_INCOME_SQL = `NOT EXISTS (
                        WITH RECURSIVE transfer_members(id) AS (VALUES (existing_transfer.id) UNION SELECT moved.original_transaction_id FROM transfer_members
                            CROSS JOIN transaction_entries moved INDEXED BY transaction_entries_refund_tx_idx ON
                                moved.transaction_id = transfer_members.id AND moved.deleted_at IS NULL AND moved.original_transaction_id IS NOT NULL)
                        SELECT 1 FROM transfer_members
                        CROSS JOIN transaction_entries member_entry INDEXED BY transaction_entries_refund_tx_idx ON
                            member_entry.transaction_id = transfer_members.id AND member_entry.deleted_at IS NULL AND member_entry.original_transaction_id IS NOT NULL
                            AND member_entry.type = '${TransactionEntryTypeEnum.DEBIT}'
                            AND (target_account.is_active = 0 OR member_entry.account_id = income_entry.account_id)
                        CROSS JOIN transactions member ON member.id = member_entry.original_transaction_id AND member.deleted_at IS NULL
                        WHERE CASE WHEN member.external_source = income_tx.external_source
                                THEN member.external_id IS NOT income_tx.external_id OR COALESCE(member.external_id, '') = ''
                                ELSE target_account.is_active = 0 AND ${buildIsBankRowSql('member')}
                            END
                            AND (
                                member.type = '${TransactionTypeEnum.INCOME}'
                                OR (member_entry.external_id IS NOT NULL AND member_entry.external_id IS NOT NULLIF(income_tx.external_id, ''))
                                OR member.from_account_id IN (SELECT id FROM accounts WHERE external_id = '${UNTRACKED_OWN_ACCOUNT_EXTERNAL_ID}')
                            )
                    )`;
