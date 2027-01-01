import { and, count, eq, getTableColumns, inArray, isNotNull, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { Db } from '../../@generic/service/db.service';
import { SyncDocStoreEnum } from '../../cloud-sync/enum/sync-doc-store.enum';
import { SyncRecordEntityTable } from '../../cloud-sync/table/sync-record-entity.table';
import { isOwnRow } from '../../cloud-sync/utils/is-own-row.util';
import { BANK_AUTHORITATIVE_ACCOUNT_TYPES } from '../constant/bank-authoritative-account-types.constant';
import { AccountCreateEntityInterface } from '../entity/account-create-entity.interface';
import { AccountUpdateEntityInterface } from '../entity/account-update-entity.interface';
import { AccountAssociationEnum } from '../enum/account-association.enum';
import { AccountDebtTypeEnum } from '../enum/account-debt-type.enum';
import { AccountTypeEnum } from '../enum/account-type.enum';
import { ExternalSourceEnum } from '../enum/external-source.enum';
import { AccountFilterInterface } from '../interface/account-filter.interface';
import { AccountEntityTable } from '../table/account-entity.table';
import { AccountExternalIdEntityTable } from '../table/account-external-id-entity.table';

export class AccountRepository extends Context.Service<AccountRepository>()('@budgie/contracts/AccountRepository', {
    make: Effect.sync(() => {
        const buildSearchWhereClause = (search: string, filter: AccountFilterInterface) => {
            const { debtType, excludeTypes, includeTypes, excludeAccountId, onlyActive } = filter;

            return {
                RAW: isOwnRow,
                parentId: { isNull: true },
                deletedAt: { isNull: true },
                titleSearch: { like: `%${search.toLowerCase()}%` },
                ...(isNotEmptyArray(includeTypes) && { type: { in: includeTypes } }),
                ...(isNotEmptyArray(excludeTypes) && { NOT: { type: { in: excludeTypes } } }),
                ...(isDefined(debtType) && { debtType }),
                ...(isDefined(excludeAccountId) && { id: { ne: excludeAccountId } }),
                ...(onlyActive === true && { isActive: true })
            } as const;
        };

        const bulkCreate = (inputs: AccountCreateEntityInterface[]) =>
            Db.query(db =>
                db
                    .insert(AccountEntityTable)
                    .values(inputs.map(input => ({ ...input, titleSearch: input.title.toLowerCase() })))
                    .returning()
            );

        const findActiveByIds = Effect.fnUntraced(function* (ids: number[], excludedTypes: AccountTypeEnum[] = []) {
            if (!isNotEmptyArray(ids)) {
                return [];
            }

            return yield* Db.query(db =>
                db.query.AccountEntityTable.findMany({
                    where: {
                        id: { in: ids },
                        deletedAt: { isNull: true },
                        ...(isNotEmptyArray(excludedTypes) && { NOT: { type: { in: excludedTypes } } })
                    }
                })
            );
        });

        return {
            create: Effect.fn('AccountRepository.create')(function* (input: AccountCreateEntityInterface) {
                const [account] = yield* bulkCreate([input]);

                return account;
            }),
            findByIds: (ids: number[]) => findActiveByIds(ids),
            findByIdsExceptBankAuthoritative: (ids: number[]) => findActiveByIds(ids, BANK_AUTHORITATIVE_ACCOUNT_TYPES),
            findByExternalIds: Effect.fn('AccountRepository.findByExternalIds')(function* (externalIds: string[]) {
                if (!isNotEmptyArray(externalIds)) {
                    return [];
                }

                return yield* Db.query(db =>
                    db.query.AccountEntityTable.findMany({
                        where: { RAW: isOwnRow, externalId: { in: externalIds }, deletedAt: { isNull: true } }
                    })
                );
            }),
            findByIbans: Effect.fn('AccountRepository.findByIbans')(function* (ibans: string[]) {
                if (!isNotEmptyArray(ibans)) {
                    return [];
                }

                return yield* Db.query(db =>
                    db.query.AccountEntityTable.findMany({
                        where: { RAW: isOwnRow, iban: { in: ibans }, deletedAt: { isNull: true } }
                    })
                );
            }),
            findIncludingArchivedByExternalKeys: Effect.fn('AccountRepository.findIncludingArchivedByExternalKeys')(function* (
                keys: string[]
            ) {
                if (!isNotEmptyArray(keys)) {
                    return [];
                }

                return yield* Db.query(db =>
                    db.query.AccountEntityTable.findMany({
                        where: { RAW: isOwnRow, OR: [{ externalId: { in: keys } }, { iban: { in: keys } }] }
                    })
                );
            }),
            findExternalIdAliases: Effect.fn('AccountRepository.findExternalIdAliases')(function* (externalIds: string[]) {
                if (!isNotEmptyArray(externalIds)) {
                    return [];
                }

                return yield* Db.query(db =>
                    db
                        .select({ externalId: AccountExternalIdEntityTable.externalId, account: getTableColumns(AccountEntityTable) })
                        .from(AccountExternalIdEntityTable)
                        .innerJoin(AccountEntityTable, eq(AccountEntityTable.id, AccountExternalIdEntityTable.accountId))
                        .where(and(isOwnRow(AccountExternalIdEntityTable), inArray(AccountExternalIdEntityTable.externalId, externalIds)))
                );
            }),
            addExternalIdAlias: (externalId: string, accountId: number) =>
                Db.query(db =>
                    db
                        .insert(AccountExternalIdEntityTable)
                        .values({ externalId, accountId })
                        .onConflictDoUpdate({
                            target: [AccountExternalIdEntityTable.syncZone, AccountExternalIdEntityTable.externalId],
                            set: { accountId }
                        })
                ),
            removeExternalIdAlias: (externalId: string) =>
                Db.query(db =>
                    db
                        .delete(AccountExternalIdEntityTable)
                        .where(and(isOwnRow(AccountExternalIdEntityTable), eq(AccountExternalIdEntityTable.externalId, externalId)))
                ),
            findLatestExternalIdAlias: (accountId: number, excludedExternalId: string | null) =>
                Db.query(db =>
                    db
                        .select({ externalId: AccountExternalIdEntityTable.externalId })
                        .from(AccountExternalIdEntityTable)
                        .where(
                            and(
                                eq(AccountExternalIdEntityTable.accountId, accountId),
                                ...(isDefined(excludedExternalId) ? [ne(AccountExternalIdEntityTable.externalId, excludedExternalId)] : [])
                            )
                        )
                        .orderBy(sql`rowid DESC`)
                        .limit(1)
                ).pipe(Effect.map(aliases => aliases.at(0)?.externalId ?? null)),
            updateById: (id: number, input: AccountUpdateEntityInterface) =>
                Db.query(db =>
                    db
                        .update(AccountEntityTable)
                        .set({ ...input, ...(isDefined(input.title) && { titleSearch: input.title.toLowerCase() }) })
                        .where(eq(AccountEntityTable.id, id))
                        .returning()
                ).pipe(Effect.map(([account]) => account)),
            archiveById: (id: number) =>
                Db.query(db =>
                    db.update(AccountEntityTable).set({ parentId: null, deletedAt: new Date() }).where(eq(AccountEntityTable.id, id))
                ),
            restoreById: (id: number) =>
                Db.query(db =>
                    db
                        .update(AccountEntityTable)
                        .set({ deletedAt: null })
                        .where(and(eq(AccountEntityTable.id, id), eq(AccountEntityTable.isExternal, false)))
                        .returning({ id: AccountEntityTable.id })
                ),
            findExternal: Db.query(db => db.query.AccountEntityTable.findMany({ where: { RAW: isOwnRow, isExternal: true } })),
            replaceById: (id: number, survivorId: number) =>
                Db.query(db =>
                    db
                        .update(AccountEntityTable)
                        .set({ parentId: survivorId, deletedAt: new Date(), externalId: null, iban: null, integrationId: null })
                        .where(eq(AccountEntityTable.id, id))
                ),
            deleteById: (id: number) =>
                Db.query(db =>
                    db
                        .delete(AccountEntityTable)
                        .where(
                            or(
                                eq(AccountEntityTable.id, id),
                                and(eq(AccountEntityTable.parentId, id), isNotNull(AccountEntityTable.deletedAt))
                            )
                        )
                ),
            getAllActiveAccounts: Db.query(db => db.select().from(AccountEntityTable).where(isNull(AccountEntityTable.deletedAt))),
            findOwnActiveAccounts: Db.query(db =>
                db.query.AccountEntityTable.findMany({ where: { RAW: isOwnRow, deletedAt: { isNull: true } } })
            ),
            findActiveInstallmentAccounts: Db.query(db =>
                db.query.AccountEntityTable.findMany({
                    where: { RAW: isOwnRow, deletedAt: { isNull: true }, debtType: AccountDebtTypeEnum.INSTALLMENT }
                })
            ),
            getAllActiveAccountsExceptBankAuthoritative: Db.query(db =>
                db
                    .select()
                    .from(AccountEntityTable)
                    .where(and(isNull(AccountEntityTable.deletedAt), notInArray(AccountEntityTable.type, BANK_AUTHORITATIVE_ACCOUNT_TYPES)))
            ),
            getAll: Db.query(db =>
                db.query.AccountEntityTable.findMany({
                    where: { parentId: { isNull: true }, deletedAt: { isNull: true } },
                    with: { [AccountAssociationEnum.INSTRUMENT]: true }
                })
            ),
            findByIdIncludingArchived: (id: number) =>
                Db.query(db =>
                    db.query.AccountEntityTable.findFirst({
                        where: { id },
                        with: { [AccountAssociationEnum.INSTRUMENT]: true }
                    })
                ),
            findByExternalSource: (externalSource: ExternalSourceEnum) =>
                Db.query(db =>
                    db.query.AccountEntityTable.findMany({
                        where: { RAW: isOwnRow, externalSource, deletedAt: { isNull: true } }
                    })
                ),
            bulkCreate,
            touchUpdatedAt: (accountIds: number[]) =>
                Db.query(db =>
                    db.update(AccountEntityTable).set({ updatedAt: new Date() }).where(inArray(AccountEntityTable.id, accountIds))
                ),
            truncateOwn: Db.query(db => db.delete(AccountEntityTable).where(isOwnRow(AccountEntityTable))),
            count: Db.query(db => db.select({ count: count() }).from(AccountEntityTable).where(isNull(AccountEntityTable.deletedAt))),
            findBySearchQuery: (search: string, filter: AccountFilterInterface = {}) =>
                Db.query(db =>
                    db.query.AccountEntityTable.findMany({
                        where: buildSearchWhereClause(search, filter),
                        with: { [AccountAssociationEnum.INSTRUMENT]: true }
                    })
                ),
            findBySearchQuerySortedByBalance: (search: string, filter: AccountFilterInterface = {}) =>
                Db.query(db =>
                    db.query.AccountEntityTable.findMany({
                        where: buildSearchWhereClause(search, filter),
                        with: { [AccountAssociationEnum.INSTRUMENT]: true },
                        orderBy: (table, { desc: descending, sql: rawSql }) => [
                            descending(table.isActive),
                            descending(rawSql`COALESCE((SELECT amount FROM account_balances WHERE account_id = ${table.id}), 0)`)
                        ]
                    })
                ),
            getAllInactive: Db.query(db =>
                db.query.AccountEntityTable.findMany({
                    where: { RAW: isOwnRow, parentId: { isNull: true }, deletedAt: { isNull: true }, isActive: false },
                    with: { [AccountAssociationEnum.INSTRUMENT]: true }
                })
            ),
            getAllArchived: Db.query(db =>
                db.query.AccountEntityTable.findMany({
                    where: {
                        RAW: table => sql`${isOwnRow(table)} AND NOT EXISTS (SELECT 1 FROM ${SyncRecordEntityTable}
                            WHERE ${SyncRecordEntityTable.syncZone} IN ${[SyncDocStoreEnum.OWN, SyncDocStoreEnum.WAITING]}
                              AND ${SyncRecordEntityTable.syncId} = ${table.syncId}
                              AND json_extract(${SyncRecordEntityTable.payload}, '$.GONE[0].isRemoved'))`,
                        parentId: { isNull: true },
                        deletedAt: { isNotNull: true }
                    },
                    with: { [AccountAssociationEnum.INSTRUMENT]: true },
                    orderBy: (table, { desc: descending }) => [descending(table.deletedAt)]
                })
            ),
            findById: (id: number) =>
                Db.query(db =>
                    db.query.AccountEntityTable.findFirst({
                        where: { id, deletedAt: { isNull: true } },
                        with: { [AccountAssociationEnum.INSTRUMENT]: true }
                    })
                ),
            findByIntegrationId: (integrationId: number) =>
                Db.query(db =>
                    db.query.AccountEntityTable.findMany({
                        where: { integrationId, deletedAt: { isNull: true } },
                        with: { [AccountAssociationEnum.INSTRUMENT]: true }
                    })
                ),
            findByIntegrationIdIncludingArchived: (integrationId: number) =>
                Db.query(db =>
                    db.query.AccountEntityTable.findMany({
                        where: { integrationId, isExternal: false },
                        with: { [AccountAssociationEnum.INSTRUMENT]: true }
                    })
                )
        };
    })
}) {
    static readonly layer = Layer.effect(AccountRepository, AccountRepository.make);
}
