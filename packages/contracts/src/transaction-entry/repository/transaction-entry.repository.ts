import { and, eq, exists, inArray, isNotNull, isNull, not, notExists, notInArray, or, sql } from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/sqlite-core';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { transactionFilters } from '../../@generic/repository/base-transaction-filter.repository';
import { Db } from '../../@generic/service/db.service';
import { AccountEntityTable } from '../../account/table/account-entity.table';
import { CategoryEntityTable } from '../../category/table/category-entity.table';
import { deriveSeedSyncId } from '../../cloud-sync/utils/derive-seed-sync-id.util';
import { isOwnRow } from '../../cloud-sync/utils/is-own-row.util';
import { DebtEventSourceEnum } from '../../debt-event/enum/debt-event-source.enum';
import { DebtEventEntityTable } from '../../debt-event/table/debt-event-entity.table';
import { TransactionTypeEnum } from '../../transaction/enum/transaction-type.enum';
import { TransactionEntityTable } from '../../transaction/table/transaction-entity.table';
import { CategorySourceEnum } from '../enum/category-source.enum';
import { TransactionEntryEntityTable } from '../table/transaction-entry-entity.table';
import { buildArchivableEntryCondition, buildRestorableEntryCondition } from '../utils/build-archivable-entry-condition.util';

import type { AccountDebtTypeEnum } from '../../account/enum/account-debt-type.enum';
import type { TransactionEntryCreateEntityInterface } from '../entity/transaction-entry-create-entity.interface';
import type { TransactionEntryUpdateInputInterface } from '../input/transaction-entry-update-input.interface';
import type { SQL } from 'drizzle-orm';

export class TransactionEntryRepository extends Context.Service<TransactionEntryRepository>()(
    '@budgie/contracts/TransactionEntryRepository',
    {
        make: Effect.sync(() => {
            const queryBuilder = new QueryBuilder();

            const requireOwnAccounts = Effect.fnUntraced(function* (inputs: readonly TransactionEntryUpdateInputInterface[]) {
                const accountIds = [...new Set(inputs.map(({ accountId }) => accountId).filter(isDefined))];

                if (!isNotEmptyArray(accountIds)) {
                    return;
                }

                const [foreign] = yield* Db.query(db =>
                    db
                        .select({ id: AccountEntityTable.id })
                        .from(AccountEntityTable)
                        .where(and(inArray(AccountEntityTable.id, accountIds), not(isOwnRow(AccountEntityTable))))
                        .limit(1)
                );

                if (isDefined(foreign)) {
                    return yield* Effect.die(new Error(`Account ${foreign.id} belongs to another person`));
                }
            });

            const deleteLiveEntries = (...conditions: SQL[]) =>
                Db.query(db =>
                    db
                        .delete(TransactionEntryEntityTable)
                        .where(and(isNull(TransactionEntryEntityTable.originalTransactionId), ...conditions))
                );

            const setEntriesArchived = (isArchived: boolean, ...conditions: SQL[]) =>
                Db.query(db =>
                    db
                        .update(TransactionEntryEntityTable)
                        .set({ deletedAt: isArchived ? new Date() : null })
                        .where(and(...conditions))
                );

            return {
                moveToConsolidatedTransaction: (sourceTransactionIds: number[], canonicalTransactionId: number) =>
                    isNotEmptyArray(sourceTransactionIds)
                        ? Db.query(db =>
                              db
                                  .update(TransactionEntryEntityTable)
                                  .set({
                                      originalTransactionId: TransactionEntryEntityTable.transactionId,
                                      transactionId: canonicalTransactionId
                                  })
                                  .where(
                                      and(
                                          inArray(TransactionEntryEntityTable.transactionId, sourceTransactionIds),
                                          transactionFilters.buildLedgerEntryCondition()
                                      )
                                  )
                          ).pipe(Effect.asVoid)
                        : Effect.void,
                hasMovedSourceEntries: Effect.fn('TransactionEntryRepository.hasMovedSourceEntries')(function* (transactionIds: number[]) {
                    if (!isNotEmptyArray(transactionIds)) {
                        return false;
                    }
                    const [entry] = yield* Db.query(db =>
                        db
                            .select({ id: TransactionEntryEntityTable.id })
                            .from(TransactionEntryEntityTable)
                            .where(
                                and(
                                    inArray(TransactionEntryEntityTable.transactionId, transactionIds),
                                    isNotNull(TransactionEntryEntityTable.originalTransactionId),
                                    isNull(TransactionEntryEntityTable.deletedAt)
                                )
                            )
                            .limit(1)
                    );

                    return isDefined(entry);
                }),
                findTransactionIdsWithLiveEntries: Effect.fn('TransactionEntryRepository.findTransactionIdsWithLiveEntries')(function* (
                    transactionIds: number[]
                ) {
                    if (!isNotEmptyArray(transactionIds)) {
                        return new Set<number>();
                    }
                    const entries = yield* Db.query(db =>
                        db
                            .select({
                                transactionId: TransactionEntryEntityTable.transactionId,
                                originalTransactionId: TransactionEntryEntityTable.originalTransactionId
                            })
                            .from(TransactionEntryEntityTable)
                            .where(
                                and(
                                    or(
                                        inArray(TransactionEntryEntityTable.transactionId, transactionIds),
                                        inArray(TransactionEntryEntityTable.originalTransactionId, transactionIds)
                                    ),
                                    isNull(TransactionEntryEntityTable.deletedAt)
                                )
                            )
                    );

                    return new Set(entries.flatMap(entry => [entry.transactionId, entry.originalTransactionId]).filter(isDefined));
                }),
                bulkCreate: Effect.fn('TransactionEntryRepository.bulkCreate')((inputs: TransactionEntryCreateEntityInterface[]) =>
                    isNotEmptyArray(inputs)
                        ? requireOwnAccounts(inputs).pipe(
                              Effect.andThen(
                                  Effect.forEach(Arr.chunksOf(inputs, 50), chunk =>
                                      Db.query(db => db.insert(TransactionEntryEntityTable).values(chunk).returning())
                                  )
                              ),
                              Effect.map(Arr.flatten)
                          )
                        : Effect.succeed([])
                ),
                updateById: Effect.fn('TransactionEntryRepository.updateById')(function* (
                    id: number,
                    input: TransactionEntryUpdateInputInterface
                ) {
                    yield* requireOwnAccounts([input]);

                    const [transactionEntry] = yield* Db.query(db =>
                        db.update(TransactionEntryEntityTable).set(input).where(eq(TransactionEntryEntityTable.id, id)).returning()
                    );
                    if (!isDefined(transactionEntry)) {
                        return yield* Effect.die(new Error(`Transaction entry ${id} not found`));
                    }

                    return transactionEntry;
                }),
                findByExternalIdsAndAccountId: Effect.fn('TransactionEntryRepository.findByExternalIdsAndAccountId')(function* (
                    externalIds: string[],
                    accountId: number
                ) {
                    if (!isNotEmptyArray(externalIds)) {
                        return [];
                    }

                    const rows = yield* Db.query(db =>
                        db
                            .select()
                            .from(TransactionEntryEntityTable)
                            .where(
                                and(
                                    inArray(TransactionEntryEntityTable.externalId, externalIds),
                                    eq(TransactionEntryEntityTable.accountId, accountId),
                                    isNull(TransactionEntryEntityTable.deletedAt)
                                )
                            )
                    );

                    return [...rows].sort((left, right) => left.id - right.id);
                }),
                deleteLedgerByTransactionIds: (transactionIds: number[]) =>
                    Db.query(db =>
                        db
                            .delete(TransactionEntryEntityTable)
                            .where(
                                and(
                                    inArray(TransactionEntryEntityTable.transactionId, transactionIds),
                                    transactionFilters.buildLedgerEntryCondition()
                                )
                            )
                    ),
                moveBackToOriginalTransactions: (canonicalTransactionId: number) =>
                    Db.query(db =>
                        db
                            .update(TransactionEntryEntityTable)
                            .set({ transactionId: TransactionEntryEntityTable.originalTransactionId, originalTransactionId: null })
                            .where(
                                and(
                                    eq(TransactionEntryEntityTable.transactionId, canonicalTransactionId),
                                    isNotNull(TransactionEntryEntityTable.originalTransactionId)
                                )
                            )
                    ),
                create: (input: TransactionEntryCreateEntityInterface) =>
                    requireOwnAccounts([input]).pipe(
                        Effect.andThen(Db.query(db => db.insert(TransactionEntryEntityTable).values([input]).returning())),
                        Effect.map(([transactionEntry]) => transactionEntry)
                    ),
                findNonTransferByTransactionIdAndExternalId: (transactionId: number, externalId: string) =>
                    Db.query(db =>
                        db.query.TransactionEntryEntityTable.findFirst({
                            where: {
                                externalId,
                                OR: [{ transactionId }, { originalTransactionId: transactionId }],
                                deletedAt: { isNull: true },
                                RAW: notExists(
                                    queryBuilder
                                        .select({ id: TransactionEntityTable.id })
                                        .from(TransactionEntityTable)
                                        .where(
                                            and(
                                                eq(TransactionEntityTable.id, transactionId),
                                                eq(TransactionEntityTable.type, TransactionTypeEnum.TRANSFER)
                                            )
                                        )
                                )
                            }
                        })
                    ),
                assignDebtPaymentCategory: (seedKey: string, debtType: AccountDebtTypeEnum) => {
                    const seedSyncId = deriveSeedSyncId(seedKey);
                    const zoneCategoryId = sql<number>`(SELECT ${CategoryEntityTable.id} FROM ${CategoryEntityTable} WHERE ${CategoryEntityTable.syncZone} = ${TransactionEntryEntityTable.syncZone} AND ${CategoryEntityTable.syncId} = ${seedSyncId} AND ${CategoryEntityTable.deletedAt} IS NULL)`;

                    return Db.query(db =>
                        db
                            .update(TransactionEntryEntityTable)
                            .set({ categoryId: zoneCategoryId, categorySource: CategorySourceEnum.DEBT_SETTLEMENT })
                            .where(
                                and(
                                    inArray(
                                        TransactionEntryEntityTable.id,
                                        queryBuilder
                                            .select({ id: DebtEventEntityTable.transactionEntryId })
                                            .from(DebtEventEntityTable)
                                            .innerJoin(AccountEntityTable, eq(AccountEntityTable.id, DebtEventEntityTable.debtAccountId))
                                            .innerJoin(
                                                TransactionEntityTable,
                                                eq(TransactionEntityTable.id, DebtEventEntityTable.transactionId)
                                            )
                                            .where(
                                                and(
                                                    eq(DebtEventEntityTable.source, DebtEventSourceEnum.INCOME_ATTACHMENT),
                                                    isNotNull(DebtEventEntityTable.transactionEntryId),
                                                    isNull(DebtEventEntityTable.deletedAt),
                                                    isNull(TransactionEntityTable.deletedAt),
                                                    eq(AccountEntityTable.debtType, debtType)
                                                )
                                            )
                                    ),
                                    transactionFilters.buildCategorizableEntryCondition(),
                                    exists(
                                        queryBuilder
                                            .select({ id: CategoryEntityTable.id })
                                            .from(CategoryEntityTable)
                                            .where(
                                                and(
                                                    eq(CategoryEntityTable.syncZone, TransactionEntryEntityTable.syncZone),
                                                    eq(CategoryEntityTable.syncId, seedSyncId),
                                                    isNull(CategoryEntityTable.deletedAt)
                                                )
                                            )
                                    ),
                                    or(
                                        isNull(TransactionEntryEntityTable.categoryId),
                                        inArray(TransactionEntryEntityTable.categorySource, [
                                            CategorySourceEnum.MCC_DEFAULT,
                                            CategorySourceEnum.AI
                                        ])
                                    )
                                )
                            )
                    );
                },
                deleteByTransactionId: (transactionId: number, keptIds: readonly number[] = []) =>
                    Db.query(db =>
                        db
                            .delete(TransactionEntryEntityTable)
                            .where(
                                and(
                                    eq(TransactionEntryEntityTable.transactionId, transactionId),
                                    notInArray(TransactionEntryEntityTable.id, [...keptIds])
                                )
                            )
                    ),
                deleteLedgerByTransactionIdAndAccountId: (transactionId: number, accountId: number) =>
                    deleteLiveEntries(
                        eq(TransactionEntryEntityTable.transactionId, transactionId),
                        eq(TransactionEntryEntityTable.accountId, accountId)
                    ),
                deleteLedgerByTransactionId: (transactionId: number, keptIds: readonly number[] = []) =>
                    deleteLiveEntries(
                        eq(TransactionEntryEntityTable.transactionId, transactionId),
                        notInArray(TransactionEntryEntityTable.id, [...keptIds])
                    ),
                deleteLiveByIds: (ids: readonly number[]) => deleteLiveEntries(inArray(TransactionEntryEntityTable.id, [...ids])),
                deleteLiveLedgerByTransactionIds: (transactionIds: readonly number[]) =>
                    Effect.forEach(
                        Arr.chunksOf(transactionIds, 500),
                        chunk => deleteLiveEntries(inArray(TransactionEntryEntityTable.transactionId, chunk)),
                        { discard: true }
                    ),
                truncateOwn: Db.query(db => db.delete(TransactionEntryEntityTable).where(isOwnRow(TransactionEntryEntityTable))),
                archiveByIds: (ids: readonly number[]) => setEntriesArchived(true, inArray(TransactionEntryEntityTable.id, [...ids])),
                restoreByIds: (ids: readonly number[]) => setEntriesArchived(false, inArray(TransactionEntryEntityTable.id, [...ids])),
                archiveByAccountIds: (accountIds: number[]) => setEntriesArchived(true, buildArchivableEntryCondition(accountIds)),
                restoreByAccountIds: (accountIds: number[], archivedAt: Date) =>
                    setEntriesArchived(false, buildRestorableEntryCondition(accountIds, archivedAt)),
                deleteByAccountId: (accountId: number) =>
                    Db.query(db => db.delete(TransactionEntryEntityTable).where(eq(TransactionEntryEntityTable.accountId, accountId)))
            };
        })
    }
) {
    static readonly layer = Layer.effect(TransactionEntryRepository, TransactionEntryRepository.make);
}
