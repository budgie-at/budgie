import { appAtomRegistry } from '@app/@generic/constant/app-atom-registry.constant';
import { householdReadyAtom } from '@app/household/constant/household-ready-atom.constant';
import { TestSeedService, assertStoredBalancesMatchLedger, makeTestDbLayer } from '@budgie-at/test-kit';
import { HouseholdMembershipService, HouseholdShareService, CloudSyncService } from '@budgie/cloud-sync';
import {
    Db,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    RejectedGroupMemberSyncIdsSchema,
    TransactionRejectedGroupRepository
} from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Order from 'effect/Order';
import * as Schema from 'effect/Schema';

import {
    FakeCloudTransport,
    testDb,
    pullDevice,
    refreshAllBalances,
    countRows,
    joinMember,
    MEMBER_ACCOUNT,
    MEMBER_DEVICE,
    pushHouseholdZone,
    readPersonalBalances,
    readSyncIds,
    acceptShareThen,
    makeSyncServiceContext
} from '../../harness';
import { testShareServiceLayer } from '../../harness/cloud/share-harness';

import type { DB } from '@budgie/contracts';

interface RejectedGroupRowInterface {
    readonly ownerSyncId: string;
    readonly zone: string;
    readonly memberSyncIds: string;
    readonly transferMemberSyncIds: string;
}

const separateMixedGroup = (memberDb: DB) =>
    memberDb.$client.unsafe(
        `INSERT INTO transaction_rejected_groups (sync_id, sync_zone, transaction_id, member_sync_ids, transfer_member_sync_ids)
        SELECT 'rejected-group-' || owner.id, owner.sync_zone, owner.id, json_array(MIN(personal.sync_id, household.sync_id), MAX(personal.sync_id, household.sync_id)), json_array(household.sync_id)
        FROM (SELECT * FROM transactions WHERE sync_zone = ? LIMIT 1) AS personal, (SELECT * FROM transactions WHERE sync_zone = ?) AS household
        INNER JOIN transactions owner ON owner.id IN (personal.id, household.id)`,
        [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE]
    );

const rejectedGroupRowsOf = (memberDb: DB) =>
    memberDb.$client.unsafe<RejectedGroupRowInterface>(
        `SELECT t.sync_id AS ownerSyncId, g.sync_zone AS zone, g.member_sync_ids AS memberSyncIds, g.transfer_member_sync_ids AS transferMemberSyncIds
        FROM transaction_rejected_groups g INNER JOIN transactions t ON t.id = g.transaction_id ORDER BY t.sync_id`
    );

describe('cloud-sync/household leave', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('member leaves', it => {
        it.effect('queues the personal owner of a rejected group whose counterpart gets a fresh id', () =>
            Effect.gen(function* () {
                const memberDb = yield* Db;
                const cloud = new FakeCloudTransport();

                yield* joinMember(memberDb, cloud);

                yield* memberDb.$client.unsafe(
                    `INSERT INTO transaction_rejected_groups (sync_id, sync_zone, transaction_id, member_sync_ids, transfer_member_sync_ids)
                    SELECT 'rejected-group', owner.sync_zone, owner.id, json_array(MIN(owner.sync_id, moved.sync_id), MAX(owner.sync_id, moved.sync_id)), '[]'
                    FROM (SELECT * FROM transactions WHERE sync_zone = ? LIMIT 1) AS owner, (SELECT * FROM transactions WHERE sync_zone = ?) AS moved`,
                    [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE]
                );
                yield* memberDb.$client.unsafe(`DELETE FROM sync_outbox`);

                const member = makeSyncServiceContext(memberDb);

                yield* acceptShareThen(
                    member,
                    Effect.flatMap(CloudSyncService, service => service.leaveHousehold())
                );

                const queued = yield* memberDb.$client.unsafe<{ readonly changedColumns: string }>(
                    `SELECT o.changed_columns AS changedColumns FROM sync_outbox o
                    INNER JOIN transactions t ON t.sync_id = o.sync_id AND t.sync_zone = o.sync_zone
                    INNER JOIN transaction_rejected_groups g ON g.transaction_id = t.id
                    WHERE o.record_type = 'Transaction'`
                );

                expect(queued.some(({ changedColumns }) => changedColumns.includes('transaction_rejected_groups'))).toBe(true);
            })
        );

        it.effect('rewrites rejected groups to the fresh transaction ids of the personal copy', () =>
            Effect.gen(function* () {
                const memberDb = yield* Db;
                const cloud = new FakeCloudTransport();

                yield* joinMember(memberDb, cloud);

                const [{ syncId: householdTransactionSyncId }] = yield* memberDb.$client.unsafe<{ readonly syncId: string }>(
                    'SELECT sync_id AS syncId FROM transactions WHERE sync_zone = ?',
                    [HOUSEHOLD_SYNC_ZONE]
                );

                yield* memberDb.$client.unsafe(
                    `INSERT INTO transaction_rejected_groups (sync_id, sync_zone, transaction_id, member_sync_ids, transfer_member_sync_ids)
                    SELECT 'rejected-group', sync_zone, id, json_array('a-other-sync-id', sync_id), '[]' FROM transactions WHERE sync_zone = ?`,
                    [HOUSEHOLD_SYNC_ZONE]
                );

                const member = makeSyncServiceContext(memberDb);

                yield* acceptShareThen(
                    member,
                    Effect.flatMap(CloudSyncService, service => service.leaveHousehold())
                );

                const [{ syncId: personalTransactionSyncId }] = yield* memberDb.$client.unsafe<{ readonly syncId: string }>(
                    `SELECT t.sync_id AS syncId FROM transactions t INNER JOIN transaction_rejected_groups g ON g.transaction_id = t.id`
                );
                const groups = yield* memberDb.$client.unsafe<{ readonly memberSyncIds: string }>(
                    `SELECT member_sync_ids AS memberSyncIds FROM transaction_rejected_groups`
                );

                expect(personalTransactionSyncId).not.toBe(householdTransactionSyncId);
                expect(groups).toHaveLength(1);
                expect(yield* Schema.decodeEffect(RejectedGroupMemberSyncIdsSchema)(groups[0].memberSyncIds)).toEqual(
                    Arr.sort(['a-other-sync-id', personalTransactionSyncId], Order.String)
                );
            })
        );

        it.effect('keeps a group of personal and household members whole on every owner of the personal copy', () =>
            Effect.gen(function* () {
                const memberDb = yield* Db;
                const cloud = new FakeCloudTransport();

                yield* joinMember(memberDb, cloud);
                yield* separateMixedGroup(memberDb);
                yield* makeSyncServiceContext(memberDb).run(
                    Effect.flatMap(HouseholdMembershipService, service => service.keepPersonalCopy())
                );

                const rows = yield* rejectedGroupRowsOf(memberDb);
                const ownerSyncIds = rows.map(({ ownerSyncId }) => ownerSyncId);
                const owners = yield* memberDb.$client.unsafe<{ readonly id: number }>(
                    `SELECT id FROM transactions WHERE sync_id IN (?, ?)`,
                    ownerSyncIds
                );

                expect(rows).toHaveLength(2);
                expect(rows.map(({ zone }) => zone)).toEqual([PERSONAL_SYNC_ZONE, PERSONAL_SYNC_ZONE]);
                expect(
                    yield* Effect.forEach(rows, ({ memberSyncIds }) => Schema.decodeEffect(RejectedGroupMemberSyncIdsSchema)(memberSyncIds))
                ).toEqual([Arr.sort(ownerSyncIds, Order.String), Arr.sort(ownerSyncIds, Order.String)]);
                expect(
                    yield* Effect.forEach(rows, ({ transferMemberSyncIds }) =>
                        Schema.decodeEffect(RejectedGroupMemberSyncIdsSchema)(transferMemberSyncIds).pipe(
                            Effect.map(syncIds => syncIds.every(syncId => ownerSyncIds.includes(syncId)) && syncIds.length === 1)
                        )
                    )
                ).toEqual([true, true]);
                expect(
                    yield* Effect.flatMap(TransactionRejectedGroupRepository, repository =>
                        repository.hasRejectedGroup(owners.map(({ id }) => id))
                    ).pipe(Effect.provide(TransactionRejectedGroupRepository.layer), Effect.provideService(Db, memberDb))
                ).toBe(true);
            })
        );

        it.effect('drops the household rows of a mixed group and keeps the personal row when the household data is dropped', () =>
            Effect.gen(function* () {
                const memberDb = yield* Db;
                const cloud = new FakeCloudTransport();

                yield* joinMember(memberDb, cloud);
                yield* separateMixedGroup(memberDb);

                const [personalRow] = (yield* rejectedGroupRowsOf(memberDb)).filter(({ zone }) => zone === PERSONAL_SYNC_ZONE);

                yield* makeSyncServiceContext(memberDb).run(
                    Effect.flatMap(HouseholdMembershipService, service => service.dropHouseholdData())
                );

                expect(yield* rejectedGroupRowsOf(memberDb)).toEqual([personalRow]);
                yield* assertStoredBalancesMatchLedger(memberDb);
            })
        );

        it.effect('keeps a personal copy with fresh ids and correct balances, and later owner edits no longer arrive', () =>
            Effect.gen(function* () {
                const memberDb = yield* Db;
                const cloud = new FakeCloudTransport();

                yield* joinMember(memberDb, cloud);

                const [ownerAccount] = yield* testDb.$client.unsafe<{ readonly id: number }>(
                    'SELECT id FROM accounts WHERE sync_zone = ?',
                    [HOUSEHOLD_SYNC_ZONE]
                );

                const ownerSyncIds = yield* readSyncIds(testDb, 'accounts', HOUSEHOLD_SYNC_ZONE);
                const [{ amount: ownerBalance }] = yield* testDb.$client.unsafe<{ readonly amount: number }>(
                    'SELECT amount FROM account_balances WHERE account_id = ?',
                    [ownerAccount.id]
                );
                const personalBefore = yield* readPersonalBalances(memberDb);

                expect(yield* countRows(memberDb, 'accounts WHERE sync_zone = ?', [HOUSEHOLD_SYNC_ZONE])).toBe(1);
                expect(yield* countRows(memberDb, 'transactions WHERE sync_zone = ?', [HOUSEHOLD_SYNC_ZONE])).toBe(1);

                const member = makeSyncServiceContext(memberDb);

                const remaining = yield* acceptShareThen(
                    member,
                    Effect.flatMap(CloudSyncService, service => service.leaveHousehold())
                );

                expect(remaining).toBeUndefined();
                expect(member.transport.calls.leftShares).toEqual(['Household']);
                expect(member.transport.calls.sharedStopped).toBe(1);
                expect(appAtomRegistry.get(householdReadyAtom)).toBe(false);

                for (const tableName of ['accounts', 'transactions', 'transaction_entries']) {
                    expect(yield* countRows(memberDb, `${tableName} WHERE sync_zone = ?`, [HOUSEHOLD_SYNC_ZONE])).toBe(0);
                }

                const personalSyncIds = yield* readSyncIds(memberDb, 'accounts', PERSONAL_SYNC_ZONE);

                expect(personalSyncIds).toHaveLength(2);
                expect(personalSyncIds.filter(syncId => ownerSyncIds.includes(syncId))).toEqual([]);

                const personalAfter = yield* readPersonalBalances(memberDb);

                expect(personalAfter.filter(({ title }) => title !== 'Household joint')).toEqual(personalBefore);
                expect(personalAfter.find(({ title }) => title === 'Household joint')?.amount).toBe(ownerBalance);
                yield* assertStoredBalancesMatchLedger(memberDb);

                const queuedAccounts = yield* memberDb.$client.unsafe<{ readonly total: number }>(
                    `SELECT COUNT(*) AS total FROM sync_outbox WHERE sync_zone = ? AND record_type = 'Account'`,
                    [PERSONAL_SYNC_ZONE]
                );

                expect(queuedAccounts[0].total).toBe(2);

                cloud.revokeShare(HOUSEHOLD_SYNC_ZONE, MEMBER_ACCOUNT);

                const seed = new TestSeedService(testDb);

                yield* seed.manualExpense({
                    accountId: ownerAccount.id,
                    amount: 3_000_000,
                    operatedAt: new Date('2026-10-03T10:00:00Z'),
                    title: 'Later edit'
                });

                yield* Effect.flatMap(HouseholdShareService, service => service.alignZones()).pipe(
                    Effect.provide(testShareServiceLayer),
                    Effect.provideService(Db, testDb)
                );
                yield* refreshAllBalances(testDb);
                yield* pushHouseholdZone(testDb, cloud);

                const delivered = yield* pullDevice(memberDb, cloud, MEMBER_DEVICE, { accountId: MEMBER_ACCOUNT });

                expect(delivered).toEqual([]);
                expect(yield* countRows(memberDb, 'transactions')).toBe(2);
            })
        );
    });
});
