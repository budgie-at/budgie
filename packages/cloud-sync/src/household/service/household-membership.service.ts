import {
    Db,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    SYNC_DELETED_RECORD_TYPE,
    RANDOM_SYNC_ID_SQL,
    SYNC_IDENTITY_TABLES,
    SyncOutboxOperationEnum,
    SyncRecordTypeEnum,
    SyncApplyStateRepository,
    SyncRecordRepository
} from '@budgie/contracts';
import { sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { SyncAccountBalanceRefresher } from '../../apply/service/sync-account-balance-refresher.service';
import { SyncMergeService } from '../../apply/service/sync-merge.service';
import { stringifySyncJson } from '../../apply/utils/stringify-sync-json.util';
import { SYNC_RECORD_DEFINITIONS } from '../../mapping/constant/sync-record-definitions.constant';
import { SyncOutboxRepository } from '../../outbox/repository/sync-outbox.repository';
import { HouseholdShareService } from '../../share/service/household-share.service';
import { buildHouseholdRemovalStatements } from '../utils/build-household-removal-statements.util';

export class HouseholdMembershipService extends Context.Service<HouseholdMembershipService>()(
    '@budgie/cloud-sync/HouseholdMembershipService',
    {
        make: Effect.gen(function* () {
            const applyStateRepository = yield* SyncApplyStateRepository;
            const householdShareService = yield* HouseholdShareService;
            const balanceRefresher = yield* SyncAccountBalanceRefresher;
            const outboxRepository = yield* SyncOutboxRepository;
            const recordRepository = yield* SyncRecordRepository;
            const mergeService = yield* SyncMergeService;
            const identityTableNames = SYNC_IDENTITY_TABLES.map(table => table.name);
            const movedTableNames = identityTableNames.filter(tableName => tableName !== 'categories' && tableName !== 'tags');
            const touchedTables = [
                ...identityTableNames,
                'settings',
                'account_balances',
                'comment_embeddings',
                'merchant_embeddings',
                'default_category_translations',
                'sync_record',
                'sync_outbox',
                'sync_pending',
                'sync_zone_registry'
            ];
            const aggregateRoots = Object.values(SYNC_RECORD_DEFINITIONS)
                .filter(({ recordType }) => recordType !== SyncRecordTypeEnum.TRANSACTION_LEG)
                .map(({ recordType, parent }) => ({ recordType, tableName: parent.tableName }));

            const findHouseholdAccounts = Db.query(db =>
                db.$client.unsafe<{ readonly id: number; readonly syncId: string }>(
                    'SELECT id, sync_id AS syncId FROM accounts WHERE sync_zone = ?',
                    [HOUSEHOLD_SYNC_ZONE]
                )
            );

            const removeHouseholdRows = Db.mutation(
                { type: 'delete', tables: touchedTables },
                Effect.forEach(buildHouseholdRemovalStatements(''), statement => Db.query(db => db.$client.unsafe(statement)), {
                    discard: true
                })
            );

            const moveTableToPersonal = (tableName: string) =>
                Db.query(db =>
                    db.run(
                        sql`UPDATE OR IGNORE ${sql.raw(tableName)} SET sync_id = ${RANDOM_SYNC_ID_SQL}, sync_zone = ${PERSONAL_SYNC_ZONE} WHERE sync_zone = ${HOUSEHOLD_SYNC_ZONE}`
                    )
                );

            const transferColumns = ['from_account_id', 'to_account_id', 'transaction_entries'];
            const rejectedGroupsTable = 'transaction_rejected_groups';
            const hasCapturedMemberSql = `EXISTS (SELECT 1 FROM json_each(rejected_group.member_sync_ids) member WHERE member.value IN (SELECT old_sync_id FROM household_transaction_sync_ids))`;

            const captureHouseholdTransactionSyncIds = Db.query(db =>
                db.$client.unsafe(`DROP TABLE IF EXISTS household_transaction_sync_ids`)
            ).pipe(
                Effect.andThen(
                    Db.query(db =>
                        db.$client.unsafe(
                            `CREATE TEMP TABLE household_transaction_sync_ids AS SELECT id, sync_id AS old_sync_id FROM transactions WHERE sync_zone = ? AND sync_id IS NOT NULL`,
                            [HOUSEHOLD_SYNC_ZONE]
                        )
                    )
                )
            );

            const remapSyncIdsSql = (column: string) => `(
                SELECT json_group_array(value) FROM (
                    SELECT COALESCE((SELECT t.sync_id FROM household_transaction_sync_ids AS captured INNER JOIN transactions AS t ON t.id = captured.id WHERE captured.old_sync_id = member.value), member.value) AS value
                    FROM json_each(rejected_group.${column}) member
                    ORDER BY value
                )
            )`;

            const findRemappedGroupOwners = Db.query(db =>
                db.$client.unsafe<{ readonly syncId: string; readonly syncZone: string }>(
                    `SELECT DISTINCT owner.sync_id AS syncId, owner.sync_zone AS syncZone
                    FROM ${rejectedGroupsTable} AS rejected_group
                    INNER JOIN transactions AS owner ON owner.id = rejected_group.transaction_id
                    WHERE owner.sync_id IS NOT NULL AND ${hasCapturedMemberSql}`
                )
            );

            const remapRejectedGroups = Db.mutation(
                { type: 'update', tables: [rejectedGroupsTable] },
                Effect.forEach(
                    [
                        `UPDATE OR IGNORE ${rejectedGroupsTable} AS rejected_group SET member_sync_ids = ${remapSyncIdsSql('member_sync_ids')}, transfer_member_sync_ids = ${remapSyncIdsSql('transfer_member_sync_ids')} WHERE ${hasCapturedMemberSql}`,
                        `DROP TABLE household_transaction_sync_ids`
                    ],
                    statement => Db.query(db => db.$client.unsafe(statement)),
                    { discard: true }
                )
            );

            const findPersonalTransfers = Db.query(db =>
                db.$client.unsafe<{ readonly syncId: string; readonly syncZone: string }>(
                    `SELECT DISTINCT t.sync_id AS syncId, t.sync_zone AS syncZone FROM transactions t
                    INNER JOIN transaction_entries e ON e.transaction_id = t.id INNER JOIN accounts a ON a.id = e.account_id
                    WHERE t.sync_id IS NOT NULL AND t.sync_zone = ? AND a.sync_zone = ?`,
                    [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE]
                )
            );

            const removeTransactionsWithoutPrivateHalf = Db.mutation(
                { type: 'delete', tables: ['transactions', 'transaction_entries'] },
                Db.query(db =>
                    db.$client.unsafe(
                        `DELETE FROM transactions WHERE sync_zone = ?1 AND EXISTS (
                            SELECT 1 FROM accounts a WHERE a.sync_zone = ?2 AND a.id IN (from_account_id, to_account_id))`,
                        [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE]
                    )
                )
            );

            const enqueueSaves = Effect.fnUntraced(function* (
                transactions: readonly { readonly syncId: string; readonly syncZone: string }[],
                columns: readonly string[]
            ) {
                const changedColumns = yield* stringifySyncJson(columns);

                yield* Effect.forEach(
                    transactions,
                    ({ syncId, syncZone }) =>
                        outboxRepository.enqueue({
                            recordType: SyncRecordTypeEnum.TRANSACTION,
                            syncZone,
                            syncId,
                            operation: SyncOutboxOperationEnum.SAVE,
                            changedColumns
                        }),
                    { discard: true }
                );
            });

            const enqueueUnrecordedPersonalRoots = Db.mutation(
                { type: 'insert', tables: ['sync_outbox'] },
                Effect.forEach(
                    aggregateRoots,
                    ({ recordType, tableName }) =>
                        Db.query(db =>
                            db.$client.unsafe(
                                `INSERT INTO sync_outbox (record_type, sync_zone, sync_id, operation, changed_columns)
                                SELECT ?, sync_zone, sync_id, 'SAVE', '[]' FROM ${tableName}
                                WHERE sync_id IS NOT NULL AND sync_zone = ?
                                AND NOT EXISTS (SELECT 1 FROM sync_record WHERE sync_record.sync_zone = ${tableName}.sync_zone AND sync_record.sync_id = ${tableName}.sync_id AND sync_record.record_type <> '${SYNC_DELETED_RECORD_TYPE}')
                                ON CONFLICT (sync_zone, sync_id) DO NOTHING`,
                                [recordType, PERSONAL_SYNC_ZONE]
                            )
                        ),
                    { discard: true }
                )
            );

            return {
                keepPersonalCopy: Effect.fn('HouseholdMembershipService.keepPersonalCopy')(function* () {
                    const movedAccountIds = yield* Db.transaction(
                        Effect.gen(function* () {
                            const accountIds = (yield* findHouseholdAccounts).map(({ id }) => id);

                            yield* applyStateRepository.withoutTriggers(
                                Effect.gen(function* () {
                                    yield* householdShareService.moveLabelsToPersonal();
                                    yield* captureHouseholdTransactionSyncIds;
                                    const personalTransfers = yield* findPersonalTransfers;

                                    yield* Db.mutation(
                                        { type: 'update', tables: movedTableNames },
                                        Effect.forEach(movedTableNames, moveTableToPersonal, { discard: true })
                                    );
                                    const remappedGroupOwners = yield* findRemappedGroupOwners;

                                    yield* remapRejectedGroups;
                                    yield* enqueueSaves(remappedGroupOwners, [rejectedGroupsTable]);
                                    yield* enqueueSaves(personalTransfers, transferColumns);
                                    yield* removeHouseholdRows;
                                })
                            );
                            yield* enqueueUnrecordedPersonalRoots;

                            return accountIds;
                        })
                    );

                    yield* balanceRefresher.refresh(movedAccountIds);
                }),
                dropHouseholdData: Effect.fn('HouseholdMembershipService.dropHouseholdData')(
                    function* () {
                        const accountIds = yield* applyStateRepository.withoutTriggers(
                            Effect.gen(function* () {
                                const accounts = yield* findHouseholdAccounts;
                                const released = yield* Effect.forEach(accounts, ({ id, syncId }) =>
                                    Effect.map(mergeService.releaseAccount(id, syncId), account => ({ ...account, syncId }))
                                );

                                yield* applyStateRepository.withTriggers(removeTransactionsWithoutPrivateHalf);
                                yield* removeHouseholdRows;
                                yield* recordRepository.bulkUpsert(
                                    released
                                        .filter(({ hasPrivateHalves }) => hasPrivateHalves)
                                        .map(({ syncId }) => ({ syncZone: HOUSEHOLD_SYNC_ZONE, syncId, recordType: SYNC_DELETED_RECORD_TYPE }))
                                );

                                const settledIds = yield* mergeService.settle(released.flatMap(({ transactionIds }) => transactionIds));

                                yield* outboxRepository.removeSavesOfLeftovers;

                                return [...released.flatMap(account => account.accountIds), ...settledIds];
                            })
                        );

                        yield* balanceRefresher.refresh(accountIds);
                    },
                    effect => Db.transaction(effect)
                )
            };
        })
    }
) {
    static readonly layer = Layer.effect(HouseholdMembershipService, HouseholdMembershipService.make).pipe(
        Layer.provide([
            SyncApplyStateRepository.layer,
            HouseholdShareService.layer,
            SyncOutboxRepository.layer,
            SyncRecordRepository.layer,
            SyncMergeService.layer
        ])
    );
}
