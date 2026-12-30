import { and, asc, eq, getTableColumns, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { Db } from '../../@generic/service/db.service';
import { ExternalSourceEnum } from '../../account/enum/external-source.enum';
import { AccountEntityTable } from '../../account/table/account-entity.table';
import { BankIntegrationEntityTable } from '../../bank-integration/table/bank-integration-entity.table';
import { BankSyncInstallId } from '../../cloud-sync/constant/bank-sync-install-id.constant';
import { SyncModeEnum } from '../enum/sync-mode.enum';
import { SyncStatusEnum } from '../enum/sync-status.enum';
import { SyncEntityTable } from '../table/sync-entity.table';

import type { DB } from '../../@generic/type/db.type';
import type { SyncCreateEntityInterface } from '../entity/sync-create-entity.interface';
import type { SyncUpdateEntityInterface } from '../entity/sync-update-entity.interface';

export class SyncRepository extends Context.Service<SyncRepository>()('@budgie/contracts/SyncRepository', {
    make: Effect.sync(() => {
        const enabledConditions = [
            eq(SyncEntityTable.enabled, true),
            isNull(SyncEntityTable.deletedAt),
            isNull(AccountEntityTable.deletedAt)
        ];
        const buildEnabledProviderConditions = (provider: ExternalSourceEnum) => [
            eq(SyncEntityTable.provider, provider),
            ...enabledConditions
        ];

        const buildOwnershipCondition = Effect.fnUntraced(function* () {
            const installId = yield* yield* BankSyncInstallId;

            return isDefined(installId)
                ? sql`NOT EXISTS (
                    SELECT 1 FROM ${BankIntegrationEntityTable}
                    WHERE ${BankIntegrationEntityTable.id} = ${AccountEntityTable.integrationId}
                        AND ${BankIntegrationEntityTable.token} <> ''
                        AND ${BankIntegrationEntityTable.ownerInstallId} IS NOT NULL
                        AND ${BankIntegrationEntityTable.ownerInstallId} <> ${installId}
                )`
                : sql`1 = 1`;
        });

        const selectWithActiveAccount = (db: DB) =>
            db
                .select(getTableColumns(SyncEntityTable))
                .from(SyncEntityTable)
                .innerJoin(AccountEntityTable, eq(SyncEntityTable.accountId, AccountEntityTable.id))
                .$dynamic();

        const getById = (id: number) =>
            Db.query(db =>
                db.query.SyncEntityTable.findFirst({
                    where: { id, deletedAt: { isNull: true } }
                })
            );

        return {
            getById,
            getPendingForwardSync: Effect.fn('SyncRepository.getPendingForwardSync')(function* (
                provider: ExternalSourceEnum,
                staleThresholdMs: number
            ) {
                const now = yield* DateTime.now;
                const staleTime = DateTime.toDateUtc(DateTime.subtractDuration(now, Duration.millis(staleThresholdMs)));
                const ownership = yield* buildOwnershipCondition();

                return yield* Db.query(db =>
                    selectWithActiveAccount(db)
                        .where(
                            and(
                                eq(SyncEntityTable.provider, provider),
                                eq(SyncEntityTable.enabled, true),
                                eq(SyncEntityTable.mode, SyncModeEnum.FORWARD),
                                isNull(SyncEntityTable.deletedAt),
                                isNull(AccountEntityTable.deletedAt),
                                ownership,
                                or(isNull(SyncEntityTable.forwardSyncedAt), lt(SyncEntityTable.forwardSyncedAt, staleTime))
                            )
                        )
                        .orderBy(asc(SyncEntityTable.forwardSyncedAt))
                );
            }),
            recordError: Effect.fn('SyncRepository.recordError')(function* (id: number, error: string) {
                const sync = yield* getById(id);

                if (isDefined(sync)) {
                    yield* Db.query(db =>
                        db
                            .update(SyncEntityTable)
                            .set({
                                lastError: error,
                                errorCount: sync.errorCount + 1
                            })
                            .where(eq(SyncEntityTable.id, id))
                    );
                }
            }),
            resetForResync: Effect.fn('SyncRepository.resetForResync')(function* (accountId: number, setupBalance: number | null) {
                const now = yield* DateTime.nowAsDate;

                yield* Db.query(db =>
                    db
                        .update(SyncEntityTable)
                        .set({
                            mode: SyncModeEnum.BACKWARD,
                            status: SyncStatusEnum.IDLE,
                            backwardSyncFromAt: now,
                            backwardSyncedAt: null,
                            forwardSyncFromAt: now,
                            forwardSyncedAt: null,
                            backwardBatchAt: null,
                            setupBalance,
                            reconciledAt: null,
                            reconciledBalance: null,
                            reconciliationTransactionId: null,
                            transactionCount: 0,
                            errorCount: 0,
                            lastError: null
                        })
                        .where(eq(SyncEntityTable.accountId, accountId))
                );
            }),
            update: (id: number, input: SyncUpdateEntityInterface) =>
                Db.query(db =>
                    db
                        .update(SyncEntityTable)
                        .set({ ...input })
                        .where(eq(SyncEntityTable.id, id))
                        .returning()
                ).pipe(Effect.map(([sync]) => sync)),
            resetForWindowedResync: (accountId: number, since: Date) =>
                Db.query(db =>
                    db
                        .update(SyncEntityTable)
                        .set({
                            mode: SyncModeEnum.FORWARD,
                            status: SyncStatusEnum.IDLE,
                            forwardSyncFromAt: since,
                            forwardSyncedAt: null
                        })
                        .where(eq(SyncEntityTable.accountId, accountId))
                ),
            recoverByAccountId: (accountId: number) =>
                Db.query(db =>
                    db
                        .update(SyncEntityTable)
                        .set({ enabled: true, status: SyncStatusEnum.IDLE, errorCount: 0, lastError: null })
                        .where(eq(SyncEntityTable.accountId, accountId))
                ),
            create: (input: SyncCreateEntityInterface) =>
                Db.query(db => db.insert(SyncEntityTable).values([input]).returning()).pipe(Effect.map(([sync]) => sync)),
            getByAccountId: (accountId: number) =>
                Db.query(db =>
                    db.query.SyncEntityTable.findFirst({
                        where: { accountId, deletedAt: { isNull: true } }
                    })
                ),
            getByProvider: (provider: ExternalSourceEnum) =>
                Db.query(db =>
                    db.query.SyncEntityTable.findMany({
                        where: { provider, deletedAt: { isNull: true } }
                    })
                ),
            findReconciledByAccountIds: (accountIds: number[]) =>
                Db.query(db =>
                    db
                        .select()
                        .from(SyncEntityTable)
                        .where(
                            and(
                                inArray(SyncEntityTable.accountId, accountIds),
                                eq(SyncEntityTable.mode, SyncModeEnum.FORWARD),
                                isNotNull(SyncEntityTable.reconciledAt),
                                isNull(SyncEntityTable.deletedAt)
                            )
                        )
                ),
            getEnabledByProvider: Effect.fn('SyncRepository.getEnabledByProvider')(function* (provider: ExternalSourceEnum) {
                const ownership = yield* buildOwnershipCondition();

                return yield* Db.query(db =>
                    selectWithActiveAccount(db).where(and(...buildEnabledProviderConditions(provider), ownership))
                );
            }),
            getPendingBackwardSync: Effect.fn('SyncRepository.getPendingBackwardSync')(function* (provider: ExternalSourceEnum) {
                const ownership = yield* buildOwnershipCondition();

                return yield* Db.query(db =>
                    selectWithActiveAccount(db)
                        .where(and(...buildEnabledProviderConditions(provider), ownership, eq(SyncEntityTable.mode, SyncModeEnum.BACKWARD)))
                        .orderBy(asc(SyncEntityTable.backwardBatchAt), asc(SyncEntityTable.id))
                );
            }),
            getAllPendingBackwardSyncs: Effect.gen(function* () {
                const ownership = yield* buildOwnershipCondition();

                return yield* Db.query(db =>
                    selectWithActiveAccount(db).where(and(...enabledConditions, ownership, eq(SyncEntityTable.mode, SyncModeEnum.BACKWARD)))
                );
            }),
            getHistorySyncs: Db.query(db =>
                db
                    .select({
                        sync: getTableColumns(SyncEntityTable),
                        account: {
                            id: AccountEntityTable.id,
                            title: AccountEntityTable.title,
                            type: AccountEntityTable.type,
                            isActive: AccountEntityTable.isActive,
                            integrationId: AccountEntityTable.integrationId
                        }
                    })
                    .from(SyncEntityTable)
                    .innerJoin(AccountEntityTable, eq(SyncEntityTable.accountId, AccountEntityTable.id))
                    .where(
                        and(
                            eq(SyncEntityTable.mode, SyncModeEnum.BACKWARD),
                            isNull(SyncEntityTable.deletedAt),
                            isNull(AccountEntityTable.deletedAt)
                        )
                    )
            ),
            setStatus: (id: number, status: SyncStatusEnum) =>
                Db.query(db => db.update(SyncEntityTable).set({ status }).where(eq(SyncEntityTable.id, id))),
            whileSyncing: <E, R>(id: number, write: Effect.Effect<unknown, E, R>) =>
                Db.transaction(
                    Effect.flatMap(getById(id), sync =>
                        sync?.status === SyncStatusEnum.SYNCING ? Effect.as(write, true) : Effect.succeed(false)
                    )
                ),
            deleteByAccountId: (accountId: number) =>
                Db.query(db => db.delete(SyncEntityTable).where(eq(SyncEntityTable.accountId, accountId))),
            setEnabled: (accountId: number, enabled: boolean) =>
                Db.query(db => db.update(SyncEntityTable).set({ enabled }).where(eq(SyncEntityTable.accountId, accountId))),
            truncate: Db.query(db => db.delete(SyncEntityTable))
        };
    })
}) {
    static readonly layer = Layer.effect(SyncRepository, SyncRepository.make);
}
