import { SQL, SQLWrapper, and, eq, gte, inArray, isNotNull, isNull, lte, ne, notInArray, or, sql } from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/sqlite-core';

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { AccountAssociationEnum } from '../../account/enum/account-association.enum';
import { AccountDebtTypeEnum } from '../../account/enum/account-debt-type.enum';
import { AccountTypeEnum } from '../../account/enum/account-type.enum';
import { AccountEntityTable } from '../../account/table/account-entity.table';
import { DebtEventAssociationEnum } from '../../debt-event/enum/debt-event-association.enum';
import { DebtEventEntityTable } from '../../debt-event/table/debt-event-entity.table';
import { TransactionEntryAssociationEnum } from '../../transaction-entry/enum/transaction-entry-association.enum';
import { TransactionEntryKindEnum } from '../../transaction-entry/enum/transaction-entry-kind.enum';
import { TransactionEntryTypeEnum } from '../../transaction-entry/enum/transaction-entry-type.enum';
import { TransactionEntryEntityTable } from '../../transaction-entry/table/transaction-entry-entity.table';
import { TransactionTagsAssociationEnum } from '../../transaction-tags/enum/transaction-tags-association.enum';
import { TransactionTagsEntityTable } from '../../transaction-tags/table/transaction-tags-entity.table';
import { TransactionAssociationEnum } from '../../transaction/enum/transaction-association.enum';
import { TransactionConsolidationTypeEnum } from '../../transaction/enum/transaction-consolidation-type.enum';
import { TransactionTypeEnum } from '../../transaction/enum/transaction-type.enum';
import { TransactionFilterInterface } from '../../transaction/interface/transaction-filter.interface';
import { TransactionEntityTable } from '../../transaction/table/transaction-entity.table';
import { LanguageEnum } from '../enum/language.enum';
import { AmountRangeInterface } from '../interface/amount-range.interface';
import { DateRangeInterface } from '../interface/date-range.interface';
import { buildTranslatedCategoryRelation } from '../utils/build-translated-category-relation.util';
import { convertToMicroUnits } from '../utils/convert-to-micro-units.util';

class BaseTransactionFilterRepository {
    private static readonly CATEGORIZABLE_TYPES = [TransactionTypeEnum.INCOME, TransactionTypeEnum.EXPENSE];
    readonly ledgerEntryFilter = { originalTransactionId: { isNull: true }, deletedAt: { isNull: true } } as const;

    private readonly queryBuilder = new QueryBuilder();

    buildFilterWhere(
        {
            tagIds,
            categoryIds,
            accountIds,
            date,
            amount
        }: Pick<TransactionFilterInterface, 'tagIds' | 'categoryIds' | 'accountIds' | 'date' | 'amount'>,
        isIdListDriving = true
    ) {
        const conditions: SQL[] = [
            this.buildVisibleTransactionCondition(),
            ...this.buildAccountCondition(accountIds),
            ...(isDefined(categoryIds) && isEmptyArray(categoryIds) ? [this.buildUncategorizedCondition()] : []),
            ...(isDefined(tagIds) && isEmptyArray(tagIds) ? [this.buildUntaggedCondition()] : []),
            ...this.buildTransactionIdListCondition(isIdListDriving ? TransactionEntityTable.id : sql`+${TransactionEntityTable.id}`, [
                ...(isNotEmptyArray(categoryIds) ? [this.buildCategoryTransactionIdsQuery(categoryIds)] : []),
                ...(isNotEmptyArray(tagIds) ? [this.buildTagTransactionIdsQuery(tagIds)] : [])
            ]),
            ...(isDefined(date) ? [this.buildDateCondition(date)] : []),
            ...(isDefined(amount) ? [this.buildAmountCondition(amount, this.buildAmountIdOperand(categoryIds, tagIds))] : [])
        ].filter(isDefined);

        // eslint-disable-next-line no-undefined
        return isNotEmptyArray(conditions) ? and(...conditions) : undefined;
    }

    buildAccountCondition(accountIds: number[] | null): SQL[] {
        if (isNotEmptyArray(accountIds)) {
            const condition = or(
                inArray(TransactionEntityTable.fromAccountId, accountIds),
                inArray(TransactionEntityTable.toAccountId, accountIds),
                inArray(TransactionEntityTable.fundAccountId, accountIds),
                inArray(TransactionEntityTable.id, this.buildTransactionIdsByEntryAccountIdsQuery(accountIds)),
                inArray(TransactionEntityTable.id, this.buildTransactionIdsByDebtEventAccountIdsQuery(accountIds))
            );

            return isDefined(condition) ? [condition] : [];
        }

        return [];
    }

    buildVisibleTransactionCondition() {
        return and(isNull(TransactionEntityTable.deletedAt), isNull(TransactionEntityTable.consolidationParentTransactionId));
    }

    buildFullTransactionRelations(language: LanguageEnum) {
        return {
            [TransactionAssociationEnum.RECEIPT]: true,
            [TransactionAssociationEnum.ENTRIES]: {
                where: this.ledgerEntryFilter,
                with: {
                    [TransactionEntryAssociationEnum.ACCOUNT]: {
                        with: {
                            [AccountAssociationEnum.INSTRUMENT]: true
                        }
                    },
                    [TransactionEntryAssociationEnum.CATEGORY]: buildTranslatedCategoryRelation(language),
                    [TransactionEntryAssociationEnum.MCC_CATEGORY]: true
                }
            },
            [TransactionAssociationEnum.TRANSACTION_TAGS]: {
                with: {
                    [TransactionTagsAssociationEnum.TAG]: true
                }
            },
            [TransactionAssociationEnum.DEBT_EVENTS]: {
                where: { deletedAt: { isNull: true } },
                with: {
                    [DebtEventAssociationEnum.DEBT_ACCOUNT]: {
                        with: {
                            [AccountAssociationEnum.INSTRUMENT]: true
                        }
                    }
                }
            },
            [TransactionAssociationEnum.FROM_ACCOUNT]: {
                with: {
                    [AccountAssociationEnum.INSTRUMENT]: true
                }
            },
            [TransactionAssociationEnum.TO_ACCOUNT]: {
                with: {
                    [AccountAssociationEnum.INSTRUMENT]: true
                }
            }
        } as const;
    }

    buildLedgerEntryCondition() {
        return and(isNull(TransactionEntryEntityTable.originalTransactionId), isNull(TransactionEntryEntityTable.deletedAt));
    }

    buildRefundAwareLedgerEntryCondition() {
        return or(
            isNull(TransactionEntryEntityTable.originalTransactionId),
            eq(TransactionEntityTable.consolidationType, TransactionConsolidationTypeEnum.REFUND)
        );
    }

    buildPrimaryLedgerEntryCondition() {
        return and(this.buildLedgerEntryCondition(), eq(TransactionEntryEntityTable.kind, TransactionEntryKindEnum.PRIMARY));
    }

    buildCategorizableEntryCondition() {
        return and(this.buildPrimaryLedgerEntryCondition(), ne(TransactionEntryEntityTable.type, TransactionEntryTypeEnum.FEE));
    }

    buildExpenseAnalyticsEntryCondition() {
        return or(
            eq(TransactionEntryEntityTable.type, TransactionEntryTypeEnum.FEE),
            and(
                eq(TransactionEntityTable.type, TransactionTypeEnum.EXPENSE),
                eq(TransactionEntryEntityTable.type, TransactionEntryTypeEnum.CREDIT)
            )
        );
    }

    buildNonDebtAccountCondition() {
        return ne(AccountEntityTable.type, AccountTypeEnum.DEBT);
    }

    buildUncategorizedEntryCondition() {
        return and(
            isNull(TransactionEntryEntityTable.categoryId),
            this.buildCategorizableEntryCondition(),
            this.buildNonDebtAccountCondition()
        );
    }

    buildNonInstallmentDebtPaymentCondition() {
        return sql`NOT EXISTS (SELECT 1 FROM ${DebtEventEntityTable} INNER JOIN ${AccountEntityTable} ON ${AccountEntityTable.id} = ${DebtEventEntityTable.debtAccountId} WHERE ${and(
            eq(DebtEventEntityTable.transactionId, TransactionEntityTable.id),
            isNull(DebtEventEntityTable.deletedAt),
            ne(AccountEntityTable.debtType, AccountDebtTypeEnum.INSTALLMENT)
        )})`;
    }

    isCategorizableTransactionType(type: TransactionTypeEnum): boolean {
        return BaseTransactionFilterRepository.CATEGORIZABLE_TYPES.includes(type);
    }

    buildCategorizableTypeCondition(types: TransactionTypeEnum[] | null) {
        return inArray(
            TransactionEntityTable.type,
            BaseTransactionFilterRepository.CATEGORIZABLE_TYPES.filter(type => !isNotEmptyArray(types) || types.includes(type))
        );
    }

    buildUntaggedCondition() {
        return notInArray(
            TransactionEntityTable.id,
            this.queryBuilder.select({ transactionId: TransactionTagsEntityTable.transactionId }).from(TransactionTagsEntityTable)
        );
    }

    private buildDateCondition({ from, to }: DateRangeInterface) {
        const parts: SQL[] = [];

        if (isDefined(from)) {
            parts.push(gte(TransactionEntityTable.operatedAt, from));
        }

        if (isDefined(to)) {
            parts.push(lte(TransactionEntityTable.operatedAt, to));
        }

        // eslint-disable-next-line no-undefined
        return isNotEmptyArray(parts) ? and(...parts) : undefined;
    }

    private buildAmountCondition({ from, to }: AmountRangeInterface, transactionId: SQLWrapper) {
        const amountParts: SQL[] = [
            ...(isDefined(from) ? [gte(TransactionEntryEntityTable.amount, convertToMicroUnits(from))] : []),
            ...(isDefined(to) ? [lte(TransactionEntryEntityTable.amount, convertToMicroUnits(to))] : [])
        ];

        if (isEmptyArray(amountParts)) {
            // eslint-disable-next-line no-undefined
            return undefined;
        }

        return inArray(
            transactionId,
            this.queryBuilder
                .select({ transactionId: TransactionEntryEntityTable.transactionId })
                .from(TransactionEntryEntityTable)
                .where(
                    and(
                        this.buildPrimaryLedgerEntryCondition(),
                        inArray(TransactionEntryEntityTable.type, [TransactionEntryTypeEnum.CREDIT, TransactionEntryTypeEnum.DEBIT]),
                        ...amountParts
                    )
                )
        );
    }

    private buildUncategorizedCondition() {
        return and(
            this.buildCategorizableTypeCondition(null),
            sql`EXISTS (SELECT 1 FROM ${TransactionEntryEntityTable} INNER JOIN ${AccountEntityTable} ON ${AccountEntityTable.id} = ${TransactionEntryEntityTable.accountId} WHERE ${TransactionEntryEntityTable.transactionId} = ${TransactionEntityTable.id} AND ${this.buildUncategorizedEntryCondition()})`,
            this.buildNonInstallmentDebtPaymentCondition()
        );
    }

    private buildAmountIdOperand(categoryIds: number[] | null, tagIds: number[] | null) {
        return isNotEmptyArray(categoryIds) || isNotEmptyArray(tagIds) ? sql`+${TransactionEntityTable.id}` : TransactionEntityTable.id;
    }

    private buildTransactionIdListCondition(transactionId: SQLWrapper, transactionIdQueries: SQLWrapper[]) {
        return isNotEmptyArray(transactionIdQueries)
            ? [
                  inArray(
                      transactionId,
                      sql`(${sql.join(
                          transactionIdQueries.map(query => query.getSQL()),
                          sql` intersect `
                      )})`
                  )
              ]
            : [];
    }

    private buildCategoryTransactionIdsQuery(categoryIds: number[]) {
        return this.queryBuilder
            .select({ transactionId: TransactionEntryEntityTable.transactionId })
            .from(TransactionEntryEntityTable)
            .where(and(inArray(TransactionEntryEntityTable.categoryId, categoryIds), this.buildPrimaryLedgerEntryCondition()));
    }

    private buildTagTransactionIdsQuery(tagIds: number[]) {
        return this.queryBuilder
            .select({ transactionId: TransactionTagsEntityTable.transactionId })
            .from(TransactionTagsEntityTable)
            .where(inArray(TransactionTagsEntityTable.tagId, tagIds));
    }

    private buildTransactionIdsByEntryAccountIdsQuery(accountIds: number[]) {
        return this.queryBuilder
            .select({ transactionId: TransactionEntryEntityTable.transactionId })
            .from(TransactionEntryEntityTable)
            .where(and(inArray(TransactionEntryEntityTable.accountId, accountIds), this.buildLedgerEntryCondition()));
    }

    private buildTransactionIdsByDebtEventAccountIdsQuery(accountIds: number[]) {
        return this.queryBuilder
            .select({ transactionId: DebtEventEntityTable.transactionId })
            .from(DebtEventEntityTable)
            .where(
                and(
                    inArray(DebtEventEntityTable.debtAccountId, accountIds),
                    isNotNull(DebtEventEntityTable.transactionId),
                    isNull(DebtEventEntityTable.deletedAt)
                )
            );
    }
}

export const transactionFilters = new BaseTransactionFilterRepository();
