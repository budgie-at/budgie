import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';

import { SyncRecordTypeEnum } from '../../cloud-sync/enum/sync-record-type.enum';
/* eslint-disable max-lines -- Transaction repository is the kitchen sink for tx queries + filter builders + bank-sync helpers */
import {
    SQL,
    and,
    asc,
    count,
    eq,
    exists,
    gt,
    gte,
    inArray,
    isNotNull,
    isNull,
    like,
    lte,
    max,
    ne,
    not,
    notExists,
    or,
    sql
} from 'drizzle-orm';
import { QueryBuilder, alias } from 'drizzle-orm/sqlite-core';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isEmptyArray, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { transactionFilters } from '../../@generic/repository/base-transaction-filter.repository';
import { Db } from '../../@generic/service/db.service';
import { ExternalSourceEnum } from '../../account/enum/external-source.enum';
import { AccountEntityTable } from '../../account/table/account-entity.table';
import { AccountExternalIdEntityTable } from '../../account/table/account-external-id-entity.table';
import { PERSONAL_SYNC_ZONE } from '../../cloud-sync/constant/personal-sync-zone.constant';
import { SyncRecordEntityTable } from '../../cloud-sync/table/sync-record-entity.table';
import { SECURITY_INSTRUMENT_TYPES } from '../../instrument/constant/security-instrument-types.constant';
import { InstrumentEntityTable } from '../../instrument/table/instrument-entity.table';
import { TransactionEntryAssociationEnum } from '../../transaction-entry/enum/transaction-entry-association.enum';
import { TransactionEntryTypeEnum } from '../../transaction-entry/enum/transaction-entry-type.enum';
import { TransactionEntryEntityTable } from '../../transaction-entry/table/transaction-entry-entity.table';
import { buildLiveTradeLegCondition } from '../../transaction-entry/utils/build-archivable-entry-condition.util';
import { TransactionAssociationEnum } from '../enum/transaction-association.enum';
import { TransactionConsolidationTypeEnum } from '../enum/transaction-consolidation-type.enum';
import { TransactionTypeEnum } from '../enum/transaction-type.enum';
import { TransactionUpdatedByEnum } from '../enum/transaction-updated-by.enum';
import { TransactionEntityTable } from '../table/transaction-entity.table';
import { deriveEmbeddingFlag } from '../utils/derive-embedding-flag.util';
import { normalizeYieldFields } from '../utils/normalize-yield-fields.util';

import type { DB } from '../../@generic/type/db.type';
import type { TransactionCreateEntityInterface } from '../entity/transaction-create-entity.interface';
import type { TransactionUpdateInputInterface } from '../input/transaction-update-input.interface';
import type { PotentialExpenseDuplicateInputInterface } from '../interface/potential-expense-duplicate-input.interface';

export class TransactionRepository extends Context.Service<TransactionRepository>()('@budgie/contracts/TransactionRepository', {
    make: Effect.sync(() => {
        const queryBuilder = new QueryBuilder();

        const buildTradeTransactionIds = (accountIds: readonly number[]) => {
            const trade = alias(TransactionEntityTable, 'trade');
            const touchedLeg = alias(TransactionEntryEntityTable, 'trade_touched_leg');
            const securityLeg = alias(TransactionEntryEntityTable, 'trade_security_leg');
            const securityAccount = alias(AccountEntityTable, 'trade_security_account');

            return queryBuilder
                .selectDistinct({ id: trade.id })
                .from(trade)
                .innerJoin(touchedLeg, eq(touchedLeg.transactionId, trade.id))
                .innerJoin(securityLeg, eq(securityLeg.transactionId, trade.id))
                .innerJoin(securityAccount, eq(securityAccount.id, securityLeg.accountId))
                .innerJoin(InstrumentEntityTable, eq(InstrumentEntityTable.id, securityAccount.instrumentId))
                .where(
                    and(
                        eq(trade.type, TransactionTypeEnum.TRANSFER),
                        inArray(touchedLeg.accountId, [...accountIds]),
                        isNull(securityLeg.originalTransactionId),
                        inArray(InstrumentEntityTable.type, SECURITY_INSTRUMENT_TYPES),
                        notExists(
                            queryBuilder
                                .select({ syncId: SyncRecordEntityTable.syncId })
                                .from(SyncRecordEntityTable)
                                .where(
                                    and(
                                        eq(SyncRecordEntityTable.syncZone, trade.syncZone),
                                        eq(SyncRecordEntityTable.syncId, trade.syncId),
                                        eq(SyncRecordEntityTable.recordType, SyncRecordTypeEnum.TRANSACTION_LEG)
                                    )
                                )
                        )
                    )
                );
        };

        const TransferCounterpartAccountTable = alias(AccountEntityTable, 'transfer_counterpart_account');
        const NOT_DELETED_ENTRY_RELATION_WHERE = { deletedAt: { isNull: true } } as const;
        const ENTRIES_WITH_MCC_CATEGORY_RELATIONS = {
            [TransactionAssociationEnum.ENTRIES]: {
                where: transactionFilters.ledgerEntryFilter,
                orderBy: { sequence: 'asc', id: 'asc' },
                with: { [TransactionEntryAssociationEnum.MCC_CATEGORY]: true }
            }
        } as const;

        const findVisibleWithLedgerEntries = (
            where: NonNullable<Parameters<DB['query']['TransactionEntityTable']['findMany']>[0]>['where'],
            orderBy?: NonNullable<Parameters<DB['query']['TransactionEntityTable']['findMany']>[0]>['orderBy']
        ) =>
            Db.query(db =>
                db.query.TransactionEntityTable.findMany({
                    where: { ...where, deletedAt: { isNull: true }, consolidationParentTransactionId: { isNull: true } },
                    with: { [TransactionAssociationEnum.ENTRIES]: { where: transactionFilters.ledgerEntryFilter } },
                    ...(isDefined(orderBy) && { orderBy })
                })
            );

        const selectOperatedAtTime = Effect.fnUntraced(function* (aggregateSql: SQL<number | null>, condition: SQL | undefined) {
            const result = yield* Db.query(db =>
                db
                    .select({ operatedAt: aggregateSql })
                    .from(TransactionEntityTable)
                    .where(and(condition, ne(TransactionEntityTable.type, TransactionTypeEnum.ADJUSTMENT)))
            );

            const time = result[0]?.operatedAt;
            if (isPositiveNumber(time)) {
                return DateTime.toDateUtc(DateTime.makeUnsafe(time * 1000));
            }

            return null;
        });

        const findExternalIdRows = Effect.fnUntraced(function* (
            externalSource: ExternalSourceEnum,
            deletedCondition: SQL,
            accountIds?: readonly number[]
        ) {
            if (isDefined(accountIds) && isEmptyArray(accountIds)) {
                return [];
            }

            return yield* Db.query(db =>
                db
                    .select({ id: TransactionEntityTable.id, externalId: TransactionEntityTable.externalId })
                    .from(TransactionEntityTable)
                    .where(
                        and(
                            eq(TransactionEntityTable.externalSource, externalSource),
                            isNotNull(TransactionEntityTable.externalId),
                            deletedCondition,
                            ...(isDefined(accountIds)
                                ? [
                                      or(
                                          inArray(TransactionEntityTable.fromAccountId, [...accountIds]),
                                          inArray(TransactionEntityTable.toAccountId, [...accountIds])
                                      )
                                  ]
                                : [])
                        )
                    )
            );
        });

        const findByIdsWithEntriesWhere = Effect.fnUntraced(function* (
            ids: number[],
            entriesWhere: typeof transactionFilters.ledgerEntryFilter | typeof NOT_DELETED_ENTRY_RELATION_WHERE
        ) {
            if (isNotEmptyArray(ids)) {
                return yield* Db.query(db =>
                    db.query.TransactionEntityTable.findMany({
                        where: { id: { in: ids } },
                        with: {
                            [TransactionAssociationEnum.ENTRIES]: {
                                where: entriesWhere
                            }
                        }
                    })
                );
            }

            return [];
        });

        const withNormalizedYieldFields = (input: TransactionCreateEntityInterface): TransactionCreateEntityInterface => ({
            ...input,
            ...normalizeYieldFields(input.type, input.yieldKind ?? null, input.yieldSourceAccountId ?? null)
        });

        const resolveYieldPatch = Effect.fnUntraced(function* (id: number, input: TransactionUpdateInputInterface) {
            const touchesYield = isDefined(input.type) || 'yieldKind' in input || 'yieldSourceAccountId' in input;
            const stored = touchesYield
                ? yield* Db.query(db =>
                      db.query.TransactionEntityTable.findFirst({
                          columns: { type: true, yieldKind: true, yieldSourceAccountId: true },
                          where: { id }
                      })
                  )
                : null;

            if (!isDefined(stored)) {
                return {};
            }

            return normalizeYieldFields(
                input.type ?? stored.type,
                'yieldKind' in input ? (input.yieldKind ?? null) : stored.yieldKind,
                'yieldSourceAccountId' in input ? (input.yieldSourceAccountId ?? null) : stored.yieldSourceAccountId
            );
        });

        const bulkCreate = Effect.fn('TransactionRepository.bulkCreate')(function* (inputs: TransactionCreateEntityInterface[]) {
            if (isNotEmptyArray(inputs)) {
                return yield* Db.query(db => db.insert(TransactionEntityTable).values(inputs.map(withNormalizedYieldFields)).returning());
            }

            return [];
        });

        return {
            findLiveIdsBySyncIds: Effect.fn('TransactionRepository.findLiveIdsBySyncIds')(function* (syncIds: readonly string[]) {
                const rows = [];
                for (let start = 0; start < syncIds.length; start += 500) {
                    rows.push(
                        ...(yield* Db.query(db =>
                            db
                                .select({ id: TransactionEntityTable.id, operatedAt: TransactionEntityTable.operatedAt })
                                .from(TransactionEntityTable)
                                .where(
                                    and(
                                        inArray(TransactionEntityTable.syncId, syncIds.slice(start, start + 500)),
                                        transactionFilters.buildVisibleTransactionCondition()
                                    )
                                )
                        ))
                    );
                }

                return rows;
            }),
            isForeignTransferLeg: (id: number) =>
                Db.unsafeRead<{ readonly id: number }>(
                    `SELECT t.id FROM transactions t INNER JOIN sync_record r ON r.sync_zone = t.sync_zone AND r.sync_id = t.sync_id WHERE t.id = ? AND r.record_type = ? LIMIT 1`,
                    [id, SyncRecordTypeEnum.TRANSACTION_LEG]
                ).pipe(Effect.map(isNotEmptyArray)),
            bulkCreate,
            findClaimedPersonalSyncIds: Effect.fn('TransactionRepository.findClaimedPersonalSyncIds')(function* (
                syncIds: readonly string[]
            ) {
                if (isEmptyArray(syncIds)) {
                    return new Set<string>();
                }

                const rows = yield* Db.query(db =>
                    db
                        .select({ syncId: TransactionEntityTable.syncId })
                        .from(TransactionEntityTable)
                        .where(
                            and(
                                eq(TransactionEntityTable.syncZone, PERSONAL_SYNC_ZONE),
                                inArray(TransactionEntityTable.syncId, [...syncIds])
                            )
                        )
                );

                return new Set(rows.map(row => row.syncId).filter(isDefined));
            }),
            findPotentialExpenseDuplicate: Effect.fn('TransactionRepository.findPotentialExpenseDuplicate')(function* (
                input: PotentialExpenseDuplicateInputInterface
            ) {
                const candidates = yield* Db.query(db =>
                    db
                        .select({
                            id: TransactionEntityTable.id,
                            title: TransactionEntityTable.title,
                            consolidationParentTransactionId: TransactionEntityTable.consolidationParentTransactionId
                        })
                        .from(TransactionEntityTable)
                        .innerJoin(
                            TransactionEntryEntityTable,
                            or(
                                and(
                                    eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id),
                                    isNull(TransactionEntryEntityTable.originalTransactionId)
                                ),
                                and(
                                    eq(TransactionEntryEntityTable.originalTransactionId, TransactionEntityTable.id),
                                    isNotNull(TransactionEntityTable.consolidationParentTransactionId)
                                )
                            )
                        )
                        .where(
                            and(
                                isNull(TransactionEntityTable.deletedAt),
                                isNull(TransactionEntryEntityTable.deletedAt),
                                inArray(TransactionEntityTable.type, [TransactionTypeEnum.EXPENSE, TransactionTypeEnum.DEBT]),
                                or(
                                    isNull(TransactionEntityTable.externalSource),
                                    inArray(TransactionEntityTable.externalSource, [
                                        ExternalSourceEnum.APPLE_PAY_AUTOMATION,
                                        ExternalSourceEnum.MANUAL
                                    ])
                                ),
                                eq(TransactionEntryEntityTable.accountId, input.accountId),
                                eq(TransactionEntryEntityTable.type, TransactionEntryTypeEnum.CREDIT),
                                eq(TransactionEntryEntityTable.amount, input.amountInMicroUnits),
                                gte(
                                    TransactionEntityTable.operatedAt,
                                    new Date(input.operatedAt.getTime() - input.timeWindowSeconds * 1000)
                                ),
                                lte(
                                    TransactionEntityTable.operatedAt,
                                    new Date(input.operatedAt.getTime() + input.timeWindowSeconds * 1000)
                                )
                            )
                        )
                );
                const duplicate = candidates.find(candidate => candidate.title.trim().toLocaleLowerCase() === input.normalizedTitle);

                return duplicate?.consolidationParentTransactionId ?? duplicate?.id ?? null;
            }),

            touchUpdatedByIds: Effect.fn('TransactionRepository.touchUpdatedByIds')(function* (
                ids: number[],
                updatedBy: TransactionUpdatedByEnum
            ) {
                if (!isNotEmptyArray(ids)) {
                    return;
                }

                yield* Db.query(db =>
                    db
                        .update(TransactionEntityTable)
                        .set({ updatedAt: new Date(), updatedBy })
                        .where(inArray(TransactionEntityTable.id, ids))
                );
            }),

            create: Effect.fn('TransactionRepository.create')(function* (input: TransactionCreateEntityInterface) {
                const [transaction] = yield* bulkCreate([input]);

                return transaction;
            }),

            updateById: Effect.fn('TransactionRepository.updateById')(function* (id: number, input: TransactionUpdateInputInterface) {
                const finalInput = { ...input, ...deriveEmbeddingFlag(input), ...(yield* resolveYieldPatch(id, input)) };
                const [transaction] = yield* Db.query(db =>
                    db.update(TransactionEntityTable).set(finalInput).where(eq(TransactionEntityTable.id, id)).returning()
                );

                if (!isDefined(transaction)) {
                    return yield* Effect.die(new Error(`Transaction ${id} not found`));
                }

                return transaction;
            }),

            findIncomeAndExpenseByExternalSources: Effect.fn('TransactionRepository.findIncomeAndExpenseByExternalSources')(function* (
                externalSources: readonly ExternalSourceEnum[],
                transactionIds: readonly number[] | null
            ) {
                if (isDefined(transactionIds) && isEmptyArray(transactionIds)) {
                    return [];
                }

                return yield* Db.query(db =>
                    db.query.TransactionEntityTable.findMany({
                        where: {
                            deletedAt: { isNull: true },
                            consolidationParentTransactionId: { isNull: true },
                            type: { in: [TransactionTypeEnum.INCOME, TransactionTypeEnum.EXPENSE] },
                            externalSource: { in: [...externalSources] },
                            ...(isDefined(transactionIds) && { id: { in: [...transactionIds] } })
                        },
                        with: {
                            [TransactionAssociationEnum.ENTRIES]: {
                                where: transactionFilters.ledgerEntryFilter
                            }
                        }
                    })
                );
            }),

            findVisibleByIdsWithEntries: Effect.fn('TransactionRepository.findVisibleByIdsWithEntries')(function* (ids: readonly number[]) {
                if (!isNotEmptyArray(ids)) {
                    return [];
                }

                const batches = yield* Effect.forEach(Arr.chunksOf(ids, 500), chunk =>
                    Db.query(db =>
                        db.query.TransactionEntityTable.findMany({
                            where: {
                                id: { in: chunk },
                                deletedAt: { isNull: true },
                                consolidationParentTransactionId: { isNull: true },
                                type: { ne: TransactionTypeEnum.ADJUSTMENT }
                            },
                            with: ENTRIES_WITH_MCC_CATEGORY_RELATIONS
                        })
                    )
                );

                return batches.flat().filter(transaction => isNotEmptyArray(transaction.entries));
            }),

            getAllAfter: (cursorId: number | null, limit: number) =>
                Db.query(db =>
                    db.query.TransactionEntityTable.findMany({
                        with: {
                            [TransactionAssociationEnum.ENTRIES]: {
                                where: {
                                    deletedAt: { isNull: true },
                                    OR: [
                                        { originalTransactionId: { isNull: true } },
                                        {
                                            [TransactionEntryAssociationEnum.TRANSACTION]: {
                                                consolidationType: TransactionConsolidationTypeEnum.REFUND
                                            }
                                        }
                                    ]
                                }
                            }
                        },
                        orderBy: (transaction, { desc }) => [desc(transaction.id)],
                        limit,
                        where: {
                            deletedAt: { isNull: true },
                            consolidationParentTransactionId: { isNull: true },
                            ...(isDefined(cursorId) && { id: { lt: cursorId } })
                        }
                    })
                ),

            findByIds: (ids: number[]) => findByIdsWithEntriesWhere(ids, transactionFilters.ledgerEntryFilter),

            findByIdsWithRefundConsolidationHistory: (ids: number[]) => findByIdsWithEntriesWhere(ids, NOT_DELETED_ENTRY_RELATION_WHERE),

            areIndependentTransferPairs: (canonicalIds: readonly number[]) =>
                Db.unsafeRead<{ readonly id: number }>(
                    `WITH batch AS (SELECT value FROM json_each(?))
                     SELECT canonical.id
                     FROM transactions canonical
                     JOIN transaction_entries entry ON entry.transaction_id = canonical.id
                     LEFT JOIN transactions source ON source.id = entry.original_transaction_id
                        AND source.consolidation_parent_transaction_id = canonical.id
                        AND source.consolidation_type IS NULL AND source.deleted_at IS NULL
                     WHERE canonical.id IN batch
                        AND canonical.consolidation_type = ? AND canonical.type = 'TRANSFER'
                        AND canonical.external_id IS NULL AND canonical.external_source IS NULL
                        AND canonical.deleted_at IS NULL AND canonical.consolidation_parent_transaction_id IS NULL
                        AND NOT EXISTS (
                            SELECT 1 FROM debt_events debt
                            WHERE debt.transaction_id IN batch
                               OR debt.transaction_entry_id IN (SELECT id FROM transaction_entries WHERE transaction_id IN batch)
                        )
                        AND NOT EXISTS (SELECT 1 FROM transaction_entries held WHERE held.original_transaction_id = canonical.id)
                        AND (SELECT COUNT(*) FROM transactions child WHERE child.consolidation_parent_transaction_id = canonical.id) = 2
                     GROUP BY canonical.id
                     HAVING COUNT(*) = 4 AND COUNT(entry.deleted_at) = 0 AND COUNT(entry.sync_id) = 4
                        AND COUNT(entry.original_transaction_id) = 2 AND COUNT(DISTINCT source.id) = 2
                        AND COUNT(CASE WHEN entry.kind = 'PRIMARY' AND entry.type = 'CREDIT' THEN 1 END) = 2
                        AND COUNT(CASE WHEN entry.kind = 'PRIMARY' AND entry.type = 'DEBIT' THEN 1 END) = 2
                        AND COUNT(CASE WHEN source.id IS NOT NULL AND entry.type = 'CREDIT' THEN 1 END) = 1
                        AND COUNT(CASE WHEN source.id IS NOT NULL AND entry.type = 'DEBIT' THEN 1 END) = 1`,
                    [JSON.stringify(canonicalIds), TransactionConsolidationTypeEnum.TRANSFER_PAIR]
                ).pipe(Effect.map(rows => rows.length === canonicalIds.length)),

            findUnconsolidatedTransferLegs: Effect.fn('TransactionRepository.findUnconsolidatedTransferLegs')(function* (
                accountId: number,
                externalSource: ExternalSourceEnum
            ) {
                const legs = yield* Db.query(db =>
                    db
                        .select({
                            counterpartAccountId: TransferCounterpartAccountTable.id,
                            transactionId: TransactionEntityTable.id,
                            entryId: TransactionEntryEntityTable.id,
                            entryExternalId: TransactionEntryEntityTable.externalId,
                            operatedAt: TransactionEntityTable.operatedAt,
                            entryType: TransactionEntryEntityTable.type,
                            amount: TransactionEntryEntityTable.amount,
                            counterpartExternalId: TransferCounterpartAccountTable.externalId,
                            counterpartIban: TransferCounterpartAccountTable.iban
                        })
                        .from(TransactionEntityTable)
                        .innerJoin(
                            TransferCounterpartAccountTable,
                            eq(
                                TransferCounterpartAccountTable.id,
                                sql`CASE WHEN ${TransactionEntityTable.fromAccountId} = ${accountId} THEN ${TransactionEntityTable.toAccountId} ELSE ${TransactionEntityTable.fromAccountId} END`
                            )
                        )
                        .innerJoin(
                            TransactionEntryEntityTable,
                            and(
                                eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id),
                                transactionFilters.buildPrimaryLedgerEntryCondition(),
                                eq(TransactionEntryEntityTable.accountId, accountId)
                            )
                        )
                        .where(
                            and(
                                transactionFilters.buildVisibleTransactionCondition(),
                                eq(TransactionEntityTable.type, TransactionTypeEnum.TRANSFER),
                                eq(TransactionEntityTable.externalSource, externalSource),
                                isNotNull(TransactionEntityTable.externalId),
                                isNull(TransactionEntityTable.consolidationType),
                                or(eq(TransactionEntityTable.fromAccountId, accountId), eq(TransactionEntityTable.toAccountId, accountId))
                            )
                        )
                );
                const aliases = isNotEmptyArray(legs)
                    ? yield* Db.query(db =>
                          db
                              .select({
                                  accountId: AccountExternalIdEntityTable.accountId,
                                  externalId: AccountExternalIdEntityTable.externalId
                              })
                              .from(AccountExternalIdEntityTable)
                              .where(
                                  inArray(AccountExternalIdEntityTable.accountId, [...new Set(legs.map(leg => leg.counterpartAccountId))])
                              )
                      )
                    : [];

                return legs.map(({ counterpartAccountId, ...leg }) => ({
                    ...leg,
                    counterpartAliasExternalIds: aliases
                        .filter(item => item.accountId === counterpartAccountId)
                        .map(item => item.externalId)
                }));
            }),

            findIdMapByExternalSource: Effect.fn('TransactionRepository.findIdMapByExternalSource')(function* (
                externalSource: ExternalSourceEnum,
                accountIds?: readonly number[]
            ) {
                const results = yield* findExternalIdRows(externalSource, isNull(TransactionEntityTable.deletedAt), accountIds);

                return new Map(
                    results.flatMap(({ id, externalId }) => {
                        if (!isDefined(externalId)) {
                            return [];
                        }

                        return [[externalId, id] as const];
                    })
                );
            }),

            getTransactionTimeByAccountId: Effect.fn('TransactionRepository.getTransactionTimeByAccountId')(function* (
                accountId: number,
                mode: 'latest' | 'earliest'
            ) {
                const aggregateSql =
                    mode === 'latest'
                        ? sql<number | null>`MAX(${TransactionEntityTable.operatedAt})`
                        : sql<number | null>`MIN(${TransactionEntityTable.operatedAt})`;

                return yield* selectOperatedAtTime(
                    aggregateSql,
                    and(...transactionFilters.buildAccountCondition([accountId]), isNull(TransactionEntityTable.deletedAt))
                );
            }),

            getEarliestTransactionTimeByAccountIdAndSource: (accountId: number, externalSource: ExternalSourceEnum) =>
                selectOperatedAtTime(
                    sql<number | null>`MIN(${TransactionEntityTable.operatedAt})`,
                    and(...transactionFilters.buildAccountCondition([accountId]), eq(TransactionEntityTable.externalSource, externalSource))
                ),

            findExternalSourcesByAccountId: (accountId: number) =>
                Db.query(db =>
                    db
                        .select({
                            externalSource: TransactionEntityTable.externalSource,
                            lastOperatedAt: sql<number>`MAX(${TransactionEntityTable.operatedAt})`
                        })
                        .from(TransactionEntityTable)
                        .where(
                            and(
                                ...transactionFilters.buildAccountCondition([accountId]),
                                isNull(TransactionEntityTable.deletedAt),
                                isNull(TransactionEntityTable.consolidationType),
                                ne(TransactionEntityTable.type, TransactionTypeEnum.ADJUSTMENT)
                            )
                        )
                        .groupBy(TransactionEntityTable.externalSource)
                ),

            archiveByAccountIds: Effect.fn('TransactionRepository.archiveByAccountIds')(function* (accountIds: number[]) {
                const ledgerEntryCondition = transactionFilters.buildLedgerEntryCondition();

                yield* Db.query(db =>
                    db
                        .update(TransactionEntityTable)
                        .set({ deletedAt: new Date() })
                        .where(
                            and(
                                or(
                                    inArray(TransactionEntityTable.toAccountId, accountIds),
                                    inArray(TransactionEntityTable.fromAccountId, accountIds)
                                ),
                                or(
                                    ne(TransactionEntityTable.type, TransactionTypeEnum.TRANSFER),
                                    notExists(
                                        db
                                            .select({ id: TransactionEntryEntityTable.id })
                                            .from(TransactionEntryEntityTable)
                                            .where(
                                                and(
                                                    eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id),
                                                    ledgerEntryCondition
                                                )
                                            )
                                    )
                                ),
                                isNull(TransactionEntityTable.deletedAt)
                            )
                        )
                );
            }),

            findWithEntriesBySyncIds: (syncIds: readonly string[]) =>
                Effect.map(
                    Effect.forEach(Arr.chunksOf(syncIds, 500), chunk =>
                        Db.query(db =>
                            db.query.TransactionEntityTable.findMany({
                                where: { syncId: { in: chunk } },
                                with: { [TransactionAssociationEnum.ENTRIES]: true }
                            })
                        )
                    ),
                    Arr.flatten
                ),

            restoreByIds: Effect.fn('TransactionRepository.restoreByIds')(function* (transactionIds: readonly number[]) {
                if (isNotEmptyArray(transactionIds)) {
                    yield* Db.query(db =>
                        db
                            .update(TransactionEntityTable)
                            .set({ deletedAt: null })
                            .where(inArray(TransactionEntityTable.id, [...transactionIds]))
                    );
                }
            }),

            archiveByIds: Effect.fn('TransactionRepository.archiveByIds')(function* (transactionIds: number[]) {
                if (isNotEmptyArray(transactionIds)) {
                    yield* Db.query(db =>
                        db
                            .update(TransactionEntityTable)
                            .set({ deletedAt: new Date() })
                            .where(inArray(TransactionEntityTable.id, transactionIds))
                    );
                }
            }),

            findMccCategorySuggestions: (mccCategoryId: number, limit: number) =>
                Db.unsafeRead<{ categoryId: number; count: number }>(
                    `WITH signals AS (
                SELECT me.category_id AS category_id
                FROM merchant_embeddings me
                INNER JOIN mcc_categories mcc ON mcc.full_description = me.mcc_description
                WHERE mcc.id = ? AND me.deleted_at IS NULL
                UNION ALL
                SELECT te.category_id
                FROM transaction_entries te
                INNER JOIN transactions t ON t.id = te.transaction_id
                WHERE te.mcc_category_id = ?
                  AND te.category_id IS NOT NULL
                  AND t.deleted_at IS NULL
                  AND te.deleted_at IS NULL
            )
            SELECT category_id AS categoryId, COUNT(*) AS count
            FROM signals
            WHERE category_id IS NOT NULL
            GROUP BY category_id
            ORDER BY COUNT(*) DESC
            LIMIT ?`,
                    [mccCategoryId, mccCategoryId, limit]
                ),

            findDeletedExternalIdsByExternalSource: Effect.fn('TransactionRepository.findDeletedExternalIdsByExternalSource')(function* (
                externalSource: ExternalSourceEnum,
                accountIds?: readonly number[]
            ) {
                const results = yield* findExternalIdRows(
                    externalSource,
                    sql`${TransactionEntityTable.deletedAt} IS NOT NULL AND EXISTS (SELECT 1 FROM ${AccountEntityTable} WHERE ${AccountEntityTable.id} IN (${TransactionEntityTable.fromAccountId}, ${TransactionEntityTable.toAccountId}) AND ${AccountEntityTable.deletedAt} IS NULL)`,
                    accountIds
                );

                return results.map(row => row.externalId).filter(isDefined);
            }),

            retitleExternalTransfers: (
                externalSources: readonly ExternalSourceEnum[],
                accountId: number,
                inflowTitle: string,
                outflowTitle: string
            ) => {
                const titleSql = sql<string>`CASE WHEN ${TransactionEntityTable.toAccountId} = ${accountId} THEN ${inflowTitle} ELSE ${outflowTitle} END`;

                return Db.query(db =>
                    db
                        .update(TransactionEntityTable)
                        .set({ title: titleSql, updatedAt: new Date() })
                        .where(
                            and(
                                isNull(TransactionEntityTable.deletedAt),
                                eq(TransactionEntityTable.type, TransactionTypeEnum.TRANSFER),
                                inArray(TransactionEntityTable.externalSource, [...externalSources]),
                                or(eq(TransactionEntityTable.toAccountId, accountId), eq(TransactionEntityTable.fromAccountId, accountId)),
                                or(
                                    isNull(TransactionEntityTable.updatedBy),
                                    ne(TransactionEntityTable.updatedBy, TransactionUpdatedByEnum.USER)
                                ),
                                ne(TransactionEntityTable.title, titleSql)
                            )
                        )
                );
            },

            touchUpdatedAt: (id: number) =>
                Db.query(db => db.update(TransactionEntityTable).set({ updatedAt: new Date() }).where(eq(TransactionEntityTable.id, id))),

            deleteByIds: (ids: number[]) =>
                Db.query(db => db.delete(TransactionEntityTable).where(inArray(TransactionEntityTable.id, ids))),
            deleteById: (id: number) => Db.query(db => db.delete(TransactionEntityTable).where(eq(TransactionEntityTable.id, id))),

            findVisibleForRuleMatchingAfter: (cursorId: number | null, limit: number) =>
                Db.query(db =>
                    db.query.TransactionEntityTable.findMany({
                        with: ENTRIES_WITH_MCC_CATEGORY_RELATIONS,
                        orderBy: (transaction, { desc }) => [desc(transaction.id)],
                        limit,
                        where: {
                            deletedAt: { isNull: true },
                            consolidationParentTransactionId: { isNull: true },
                            type: { ne: TransactionTypeEnum.ADJUSTMENT },
                            ...(isDefined(cursorId) && { id: { lt: cursorId } })
                        }
                    })
                ),

            getByIdRaw: (id: number) => Db.query(db => db.query.TransactionEntityTable.findFirst({ where: { id } })),

            getByIdWithEntries: (id: number) =>
                Db.query(db =>
                    db.query.TransactionEntityTable.findFirst({
                        where: { id },
                        with: {
                            [TransactionAssociationEnum.ENTRIES]: {
                                where: transactionFilters.ledgerEntryFilter
                            }
                        }
                    })
                ),

            truncate: Db.query(db => db.delete(TransactionEntityTable)),

            reconcileTrades: Effect.fn('TransactionRepository.reconcileTrades')(function* (accountIds: readonly number[]) {
                const isTrade = inArray(TransactionEntityTable.id, buildTradeTransactionIds(accountIds));
                const isTradeLeg = inArray(TransactionEntryEntityTable.transactionId, buildTradeTransactionIds(accountIds));
                const hasLiveLeg = exists(
                    queryBuilder
                        .select({ id: TransactionEntryEntityTable.id })
                        .from(TransactionEntryEntityTable)
                        .where(
                            and(
                                eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id),
                                transactionFilters.buildLedgerEntryCondition()
                            )
                        )
                );

                const legAccount = alias(AccountEntityTable, 'trade_leg_account');
                const buildArchiveStamp = (hidingAccountDeletedAt: SQL) =>
                    sql`MAX(${Math.floor(Date.now() / 1000)}, COALESCE((${hidingAccountDeletedAt}), 0))`;

                yield* Db.query(db =>
                    db
                        .update(TransactionEntryEntityTable)
                        .set({
                            deletedAt: buildArchiveStamp(
                                queryBuilder
                                    .select({ deletedAt: legAccount.deletedAt })
                                    .from(legAccount)
                                    .where(eq(legAccount.id, TransactionEntryEntityTable.accountId))
                                    .getSQL()
                            )
                        })
                        .where(and(isTradeLeg, isNull(TransactionEntryEntityTable.deletedAt), not(buildLiveTradeLegCondition())))
                );
                yield* Db.query(db =>
                    db
                        .update(TransactionEntryEntityTable)
                        .set({ deletedAt: null })
                        .where(and(isTradeLeg, isNotNull(TransactionEntryEntityTable.deletedAt), buildLiveTradeLegCondition()))
                );
                yield* Db.query(db =>
                    db
                        .update(TransactionEntityTable)
                        .set({
                            deletedAt: buildArchiveStamp(
                                queryBuilder
                                    .select({ deletedAt: max(legAccount.deletedAt) })
                                    .from(TransactionEntryEntityTable)
                                    .innerJoin(legAccount, eq(legAccount.id, TransactionEntryEntityTable.accountId))
                                    .where(eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id))
                                    .getSQL()
                            )
                        })
                        .where(and(isTrade, isNull(TransactionEntityTable.deletedAt), not(hasLiveLeg)))
                );
                yield* Db.query(db =>
                    db
                        .update(TransactionEntityTable)
                        .set({ deletedAt: null })
                        .where(and(isTrade, isNotNull(TransactionEntityTable.deletedAt), hasLiveLeg))
                );

                const tradeLegs = yield* Db.query(db =>
                    db
                        .selectDistinct({ accountId: TransactionEntryEntityTable.accountId })
                        .from(TransactionEntryEntityTable)
                        .where(isTradeLeg)
                );

                return tradeLegs.map(({ accountId }) => accountId);
            }),

            restoreByAccountIds: (accountIds: number[], archivedAt: Date) =>
                Db.query(db =>
                    db
                        .update(TransactionEntityTable)
                        .set({ deletedAt: null })
                        .where(
                            and(
                                or(
                                    inArray(TransactionEntityTable.toAccountId, accountIds),
                                    inArray(TransactionEntityTable.fromAccountId, accountIds)
                                ),
                                gte(TransactionEntityTable.deletedAt, archivedAt),
                                exists(
                                    db
                                        .select({ id: TransactionEntryEntityTable.id })
                                        .from(TransactionEntryEntityTable)
                                        .where(
                                            or(
                                                eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id),
                                                eq(TransactionEntryEntityTable.originalTransactionId, TransactionEntityTable.id)
                                            )
                                        )
                                )
                            )
                        )
                ),

            findByAccountIdsWithEntries: (accountIds: readonly number[]) =>
                findVisibleWithLedgerEntries(
                    { OR: [{ fromAccountId: { in: [...accountIds] } }, { toAccountId: { in: [...accountIds] } }] },
                    { operatedAt: 'asc', id: 'asc' }
                ),

            findTransfersIntoAccountSince: (accountId: number, since: Date, externalSources: readonly ExternalSourceEnum[]) =>
                findVisibleWithLedgerEntries(
                    {
                        type: TransactionTypeEnum.TRANSFER,
                        toAccountId: accountId,
                        operatedAt: { gte: since },
                        externalSource: { in: [...externalSources] }
                    },
                    { operatedAt: 'asc', id: 'asc' }
                ),

            findIncomesBySourcesSince: (
                externalSources: readonly ExternalSourceEnum[],
                since: Date,
                transactionIds: readonly number[] | null
            ) =>
                findVisibleWithLedgerEntries(
                    {
                        type: TransactionTypeEnum.INCOME,
                        operatedAt: { gte: since },
                        externalSource: { in: [...externalSources] },
                        ...(isDefined(transactionIds) && { id: { in: [...transactionIds] } })
                    },
                    { operatedAt: 'asc', id: 'asc' }
                ),

            findTransfersFromAccountByExternalIdPrefix: (accountId: number, externalIdPrefix: string) =>
                findVisibleWithLedgerEntries({
                    type: TransactionTypeEnum.TRANSFER,
                    fromAccountId: accountId,
                    externalId: { like: `${externalIdPrefix}%` }
                }),

            findTransfersForConversion: (accountId: number) =>
                findVisibleWithLedgerEntries({
                    type: TransactionTypeEnum.TRANSFER,
                    OR: [{ fromAccountId: accountId }, { toAccountId: accountId }]
                }),

            deleteByAccountId: (accountId: number) =>
                Db.query(db =>
                    db
                        .delete(TransactionEntityTable)
                        .where(
                            and(
                                or(eq(TransactionEntityTable.fromAccountId, accountId), eq(TransactionEntityTable.toAccountId, accountId)),
                                ne(TransactionEntityTable.type, TransactionTypeEnum.TRANSFER)
                            )
                        )
                ),

            convertTransfersFromAccountToIncome: (accountId: number) =>
                Db.query(db =>
                    db
                        .update(TransactionEntityTable)
                        .set({ type: TransactionTypeEnum.INCOME, fromAccountId: sql`NULL`, exchangeRate: 1 })
                        .where(
                            and(
                                eq(TransactionEntityTable.type, TransactionTypeEnum.TRANSFER),
                                eq(TransactionEntityTable.fromAccountId, accountId),
                                transactionFilters.buildVisibleTransactionCondition()
                            )
                        )
                ),

            convertTransfersToAccountToExpense: (accountId: number) =>
                Db.query(db =>
                    db
                        .update(TransactionEntityTable)
                        .set({ type: TransactionTypeEnum.EXPENSE, toAccountId: sql`NULL`, exchangeRate: 1 })
                        .where(
                            and(
                                eq(TransactionEntityTable.type, TransactionTypeEnum.TRANSFER),
                                eq(TransactionEntityTable.toAccountId, accountId),
                                transactionFilters.buildVisibleTransactionCondition()
                            )
                        )
                ),

            detachTransfersFromAccount: Effect.fn('TransactionRepository.detachTransfersFromAccount')(function* (accountId: number) {
                yield* Db.query(db =>
                    db
                        .update(TransactionEntityTable)
                        .set({ fromAccountId: sql`NULL` })
                        .where(
                            and(
                                eq(TransactionEntityTable.type, TransactionTypeEnum.TRANSFER),
                                eq(TransactionEntityTable.fromAccountId, accountId)
                            )
                        )
                );
                yield* Db.query(db =>
                    db
                        .update(TransactionEntityTable)
                        .set({ toAccountId: sql`NULL` })
                        .where(
                            and(
                                eq(TransactionEntityTable.type, TransactionTypeEnum.TRANSFER),
                                eq(TransactionEntityTable.toAccountId, accountId)
                            )
                        )
                );
            }),

            findCommentTitledCandidatesAfter: (externalSource: ExternalSourceEnum, titlePrefix: string, afterId: number, limit: number) =>
                Db.query(db =>
                    db
                        .select({ id: TransactionEntityTable.id, comment: TransactionEntityTable.comment })
                        .from(TransactionEntityTable)
                        .where(
                            and(
                                isNull(TransactionEntityTable.deletedAt),
                                eq(TransactionEntityTable.externalSource, externalSource),
                                like(TransactionEntityTable.title, `${titlePrefix}%`),
                                eq(TransactionEntityTable.title, TransactionEntityTable.comment),
                                gt(TransactionEntityTable.id, afterId)
                            )
                        )
                        .orderBy(asc(TransactionEntityTable.id))
                        .limit(limit)
                ),

            retitleCommentTitled: (transactionId: number, comment: string, title: string) =>
                Db.query(db =>
                    db
                        .update(TransactionEntityTable)
                        .set({
                            title,
                            needsEmbedding: sql`CASE WHEN ${inArray(TransactionEntityTable.type, [TransactionTypeEnum.TRANSFER, TransactionTypeEnum.ADJUSTMENT])} THEN ${TransactionEntityTable.needsEmbedding} ELSE 1 END`
                        })
                        .where(
                            and(
                                eq(TransactionEntityTable.id, transactionId),
                                eq(TransactionEntityTable.title, comment),
                                eq(TransactionEntityTable.comment, comment)
                            )
                        )
                ).pipe(Effect.asVoid),

            retitleCommentTitledBatch: Effect.fn('TransactionRepository.retitleCommentTitledBatch')(function* (
                updates: readonly { readonly id: number; readonly comment: string; readonly title: string }[]
            ) {
                if (!isNotEmptyArray(updates)) {
                    return;
                }

                const batchSize = 100;

                for (let index = 0; index < updates.length; index += batchSize) {
                    const batch = updates.slice(index, index + batchSize);
                    const whenTitle = sql.join(
                        batch.map(update => sql`WHEN ${update.id} THEN ${update.title}`),
                        sql` `
                    );
                    const whenComment = sql.join(
                        batch.map(update => sql`WHEN ${update.id} THEN ${update.comment}`),
                        sql` `
                    );

                    yield* Db.query(db =>
                        db
                            .update(TransactionEntityTable)
                            .set({
                                title: sql<string>`CASE ${TransactionEntityTable.id} ${whenTitle} END`,
                                needsEmbedding: sql`CASE WHEN ${inArray(TransactionEntityTable.type, [TransactionTypeEnum.TRANSFER, TransactionTypeEnum.ADJUSTMENT])} THEN ${TransactionEntityTable.needsEmbedding} ELSE 1 END`
                            })
                            .where(
                                and(
                                    inArray(
                                        TransactionEntityTable.id,
                                        batch.map(update => update.id)
                                    ),
                                    eq(TransactionEntityTable.title, TransactionEntityTable.comment),
                                    sql`${TransactionEntityTable.comment} = CASE ${TransactionEntityTable.id} ${whenComment} END`
                                )
                            )
                    );
                }
            }),

            countAllActive: Db.query(db =>
                db.select({ value: count() }).from(TransactionEntityTable).where(isNull(TransactionEntityTable.deletedAt))
            ).pipe(Effect.map(([row]) => row.value))
        };
    })
}) {
    static readonly layer = Layer.effect(TransactionRepository, TransactionRepository.make);
}
