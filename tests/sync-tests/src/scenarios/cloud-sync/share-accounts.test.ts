import { TestSeedService } from '@budgie-at/test-kit';
import { HouseholdShareService, SyncUploadService } from '@budgie/cloud-sync';
import { Db, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, SyncZoneRoleEnum } from '@budgie/contracts';
import { describe, expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';

import {
    testDb,
    refreshAllBalances,
    uploadDevice,
    OPERATED_AT,
    countRows,
    onShareDevice,
    pullZones,
    queryRows,
    reconcileDevice,
    shareDevices,
    expectLedgers,
    expectNoRejections,
    expectTitleZones,
    pullHousehold,
    shareAndUpload,
    startHousehold
} from '../../harness';

import type { DB } from '@budgie/contracts';

const OWNER_DEVICE = 'owner-device';
const MEMBER_DEVICE = 'member-device';
const GROCERIES_ID = 11;
const JOINT_AND_WALLET = [
    ['Joint', HOUSEHOLD_SYNC_ZONE],
    ['Wallet', PERSONAL_SYNC_ZONE]
] as const;
const SHARED_TRANSACTIONS = [
    ['Dinner', HOUSEHOLD_SYNC_ZONE],
    ['Lunch', HOUSEHOLD_SYNC_ZONE]
] as const;

const unshareAccount = (database: DB, accountId: number) =>
    onShareDevice(
        database,
        Effect.flatMap(HouseholdShareService, service => service.unshareAccount(accountId))
    );

const seedJointHistory = Effect.gen(function* () {
    const seed = new TestSeedService(testDb);
    const joint = yield* seed.account({ title: 'Joint' });
    const wallet = yield* seed.account({ title: 'Wallet' });
    const pizza = yield* seed.category('Pizza night');
    const trip = yield* seed.tag('trip');
    const lunch = yield* seed.manualExpense({
        accountId: joint.id,
        amount: 5_000_000,
        operatedAt: OPERATED_AT,
        title: 'Lunch',
        categoryId: GROCERIES_ID
    });
    const dinner = yield* seed.manualExpense({
        accountId: joint.id,
        amount: 7_000_000,
        operatedAt: OPERATED_AT,
        title: 'Dinner',
        categoryId: pizza.id
    });

    yield* seed.transactionTag(dinner.id, trip.id);

    const snack = yield* seed.manualExpense({
        accountId: wallet.id,
        amount: 1_000_000,
        operatedAt: OPERATED_AT,
        title: 'Private snack',
        categoryId: pizza.id
    });

    yield* refreshAllBalances(testDb);

    return { joint, wallet, pizza, trip, lunch, dinner, snack };
});

const startJointShare = (memberRole: SyncZoneRoleEnum) =>
    Effect.gen(function* () {
        const { deviceB, clouds } = yield* startHousehold(memberRole);
        const { joint } = yield* seedJointHistory;

        yield* uploadDevice(testDb, clouds);

        return { deviceB, clouds, joint };
    });

const shareWithOwnerSecondDevice = Effect.gen(function* () {
    const { deviceB, clouds, joint } = yield* startJointShare(SyncZoneRoleEnum.OWNER);

    yield* pullZones(deviceB, clouds.personal, OWNER_DEVICE, [PERSONAL_SYNC_ZONE]);
    yield* shareAndUpload(testDb, clouds, joint.id);

    return { deviceB, clouds };
});

const insertPersonalRejectedGroup = (database: DB, title: string) =>
    database.$client.unsafe(
        `INSERT INTO transaction_rejected_groups (sync_id, sync_zone, transaction_id, member_sync_ids, transfer_member_sync_ids)
        SELECT 'rejected-group', ?, id, json_array('a-other-sync-id', sync_id), '[]' FROM transactions WHERE title = ?`,
        [PERSONAL_SYNC_ZONE, title]
    );

const shareJointWithMisalignedGroup = (title: string) =>
    Effect.gen(function* () {
        const { clouds, joint } = yield* startJointShare(SyncZoneRoleEnum.PARTICIPANT);

        yield* shareAndUpload(testDb, clouds, joint.id);
        yield* insertPersonalRejectedGroup(testDb, title);
        yield* testDb.$client.unsafe(`DELETE FROM sync_outbox`);

        return joint;
    });

const expectRejectedGroupZone = (database: DB, zone: string) =>
    Effect.gen(function* () {
        expect(yield* queryRows(database, `SELECT sync_zone AS zone FROM transaction_rejected_groups`)).toEqual([{ zone }]);
    });

describe('cloud-sync/share-accounts', () => {
    shareDevices('two devices', it => {
        it.effect('uploads an unshared account although its earlier move to the household arrives again', () =>
            Effect.gen(function* () {
                const { clouds, joint } = yield* startJointShare(SyncZoneRoleEnum.PARTICIPANT);

                yield* shareAndUpload(testDb, clouds, joint.id);
                yield* unshareAccount(testDb, joint.id);
                yield* pullZones(testDb, clouds.personal, OWNER_DEVICE, [PERSONAL_SYNC_ZONE]);
                expect(yield* countRows(testDb, `sync_pending WHERE record_type = 'Account'`)).toBe(0);

                yield* uploadDevice(testDb, clouds);
                expect(yield* countRows(testDb, 'sync_outbox')).toBe(0);
                yield* expectTitleZones(testDb, 'accounts', [
                    ['Joint', PERSONAL_SYNC_ZONE],
                    ['Wallet', PERSONAL_SYNC_ZONE]
                ]);
            })
        );

        it.effect('moves an account with its history to the household and the member receives only the shared data', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, joint } = yield* startJointShare(SyncZoneRoleEnum.PARTICIPANT);

                yield* shareAndUpload(testDb, clouds, joint.id);

                expectNoRejections(yield* pullHousehold(deviceB, clouds, MEMBER_DEVICE));
                yield* expectTitleZones(deviceB, 'accounts', [['Joint', HOUSEHOLD_SYNC_ZONE]]);
                yield* expectTitleZones(deviceB, 'transactions', SHARED_TRANSACTIONS);
                expect(
                    yield* queryRows(
                        deviceB,
                        `SELECT t.title AS title, c.title AS category, c.sync_zone AS categoryZone FROM transaction_entries e
                        INNER JOIN transactions t ON t.id = e.transaction_id INNER JOIN categories c ON c.id = e.category_id ORDER BY t.title`
                    )
                ).toEqual([
                    { title: 'Dinner', category: 'Pizza night', categoryZone: HOUSEHOLD_SYNC_ZONE },
                    { title: 'Lunch', category: 'Groceries', categoryZone: HOUSEHOLD_SYNC_ZONE }
                ]);
                expect(
                    yield* queryRows(
                        deviceB,
                        `SELECT g.title AS title, g.sync_zone AS zone FROM transaction_tags tt INNER JOIN tags g ON g.id = tt.tag_id`
                    )
                ).toEqual([{ title: 'trip', zone: HOUSEHOLD_SYNC_ZONE }]);
                expect(yield* countRows(deviceB, `categories WHERE title = 'Groceries'`)).toBe(2);
                expect(yield* countRows(deviceB, `categories WHERE title = 'Pizza night'`)).toBe(1);
                expect(yield* countRows(deviceB, `sync_pending`)).toBe(0);

                yield* expectTitleZones(testDb, 'accounts', JOINT_AND_WALLET);
                yield* expectTitleZones(testDb, 'transactions', [...SHARED_TRANSACTIONS, ['Private snack', PERSONAL_SYNC_ZONE]]);
                expect(yield* countRows(testDb, `categories WHERE title = 'Pizza night'`)).toBe(2);
                expect(yield* countRows(testDb, `sync_outbox`)).toBe(0);
                expect(
                    yield* onShareDevice(
                        testDb,
                        Effect.flatMap(HouseholdShareService, service => service.findSharedAccountIds)
                    )
                ).toEqual([joint.id]);
                yield* expectLedgers(testDb, deviceB);
            })
        );

        it.effect('requires consent to share the parent, sibling and their history when a child is selected', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
                const { joint } = yield* seedJointHistory;
                const seed = new TestSeedService(testDb);
                const child = yield* seed.account({ title: 'Card', parentId: joint.id });
                const sibling = yield* seed.account({ title: 'Savings', parentId: joint.id });

                yield* seed.manualExpense({ accountId: sibling.id, amount: 2_000_000, operatedAt: OPERATED_AT, title: 'Trip' });
                yield* refreshAllBalances(testDb);
                yield* uploadDevice(testDb, clouds);

                const shareChild = (confirmed: boolean) =>
                    onShareDevice(
                        testDb,
                        Effect.flatMap(HouseholdShareService, service =>
                            service.shareAccountsWithConfirmation([child.id], Effect.succeed(confirmed))
                        )
                    );

                yield* shareChild(false);
                expect(yield* countRows(testDb, `accounts WHERE sync_zone = '${PERSONAL_SYNC_ZONE}'`)).toBe(4);
                expect(yield* countRows(testDb, `transactions WHERE sync_zone = '${PERSONAL_SYNC_ZONE}'`)).toBe(4);
                expect(yield* countRows(testDb, 'sync_outbox')).toBe(0);

                yield* shareChild(true);
                yield* uploadDevice(testDb, clouds);

                expectNoRejections(yield* pullHousehold(deviceB, clouds, MEMBER_DEVICE));
                yield* expectTitleZones(deviceB, 'accounts', [
                    ['Card', HOUSEHOLD_SYNC_ZONE],
                    ['Joint', HOUSEHOLD_SYNC_ZONE],
                    ['Savings', HOUSEHOLD_SYNC_ZONE]
                ]);
                yield* expectTitleZones(deviceB, 'transactions', [...SHARED_TRANSACTIONS, ['Trip', HOUSEHOLD_SYNC_ZONE]]);
                yield* expectLedgers(testDb, deviceB);
            })
        );

        it.effect('skips confirmation for standalone accounts even if part of the selection is already shared', () =>
            Effect.gen(function* () {
                yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
                const { joint, wallet } = yield* seedJointHistory;

                yield* onShareDevice(
                    testDb,
                    Effect.gen(function* () {
                        const service = yield* HouseholdShareService;
                        const unexpectedPrompt = Effect.die('Unexpected group confirmation');

                        yield* service.shareAccountsWithConfirmation([joint.id], unexpectedPrompt);
                        yield* service.shareAccountsWithConfirmation([joint.id, wallet.id], unexpectedPrompt);
                    })
                );

                expect(yield* countRows(testDb, `accounts WHERE sync_zone = '${HOUSEHOLD_SYNC_ZONE}'`)).toBe(2);
            })
        );

        it.effect('commits account changes and history batches separately', () =>
            Effect.gen(function* () {
                yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
                const { joint } = yield* seedJointHistory;
                const seed = new TestSeedService(testDb);
                let commits = 0;

                yield* Effect.forEach(
                    Array.from({ length: 100 }, (_, index) => index),
                    index =>
                        seed.manualExpense({ accountId: joint.id, amount: 1_000_000, operatedAt: OPERATED_AT, title: `Expense ${index}` })
                );
                yield* refreshAllBalances(testDb);
                yield* onShareDevice(
                    testDb,
                    Effect.flatMap(HouseholdShareService, service => service.shareAccount(joint.id))
                ).pipe(
                    Effect.provideService(Db.TransactionBoundary, transaction =>
                        Effect.tap(transaction, () =>
                            Effect.sync(() => {
                                commits += 1;
                            })
                        )
                    )
                );

                expect(commits).toBeGreaterThanOrEqual(3);
                expect(yield* countRows(testDb, `transactions WHERE sync_zone = '${HOUSEHOLD_SYNC_ZONE}'`)).toBe(102);
            })
        );

        it.effect('asks again when a card changes parent during confirmation and respects cancellation', () =>
            Effect.gen(function* () {
                yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
                const { joint, wallet } = yield* seedJointHistory;
                const child = yield* new TestSeedService(testDb).account({ title: 'Card', parentId: joint.id });
                let prompts = 0;
                const confirm = Effect.gen(function* () {
                    prompts += 1;
                    if (prompts === 1) {
                        yield* testDb.$client.unsafe('UPDATE accounts SET parent_id = ? WHERE id = ?', [wallet.id, child.id]);

                        return true;
                    }

                    return false;
                }).pipe(Effect.orDie);

                yield* onShareDevice(
                    testDb,
                    Effect.flatMap(HouseholdShareService, service => service.shareAccountsWithConfirmation([child.id], confirm))
                );

                expect(prompts).toBe(2);
                expect(yield* countRows(testDb, `accounts WHERE sync_zone = '${PERSONAL_SYNC_ZONE}'`)).toBe(3);
                expect(yield* countRows(testDb, `transactions WHERE sync_zone = '${PERSONAL_SYNC_ZONE}'`)).toBe(3);
            })
        );

        it.effect('moves the account back on unshare and removes the shared data from the member', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, joint } = yield* startJointShare(SyncZoneRoleEnum.PARTICIPANT);

                yield* shareAndUpload(testDb, clouds, joint.id);
                yield* pullHousehold(deviceB, clouds, MEMBER_DEVICE);
                yield* unshareAccount(testDb, joint.id);
                yield* uploadDevice(testDb, clouds);

                expectNoRejections(yield* pullHousehold(deviceB, clouds, MEMBER_DEVICE));
                expect(yield* countRows(deviceB, `accounts`)).toBe(0);
                expect(yield* countRows(deviceB, `transactions`)).toBe(0);
                expect(yield* countRows(deviceB, `transaction_entries`)).toBe(0);
                expect(yield* countRows(testDb, `accounts WHERE sync_zone = '${PERSONAL_SYNC_ZONE}'`)).toBe(2);
                expect(yield* countRows(testDb, `transactions WHERE sync_zone = '${PERSONAL_SYNC_ZONE}'`)).toBe(3);
                expect(yield* countRows(testDb, `transaction_entries WHERE sync_zone <> '${PERSONAL_SYNC_ZONE}'`)).toBe(0);
                expect(
                    yield* countRows(
                        testDb,
                        `transaction_tags tt INNER JOIN tags g ON g.id = tt.tag_id WHERE g.sync_zone <> '${PERSONAL_SYNC_ZONE}'`
                    )
                ).toBe(0);
                expect(
                    yield* countRows(
                        testDb,
                        `transaction_entries e INNER JOIN categories c ON c.id = e.category_id INNER JOIN accounts a ON a.id = e.account_id WHERE c.sync_zone <> a.sync_zone`
                    )
                ).toBe(0);
                expect(yield* countRows(testDb, `sync_outbox`)).toBe(0);
                yield* expectLedgers(testDb, deviceB);
            })
        );

        it.effect('unshares a child linked just before the account move starts', () =>
            Effect.gen(function* () {
                const { clouds } = yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
                const { joint, wallet } = yield* seedJointHistory;

                yield* uploadDevice(testDb, clouds);
                yield* onShareDevice(
                    testDb,
                    Effect.flatMap(HouseholdShareService, service => service.shareAccounts([joint.id, wallet.id]))
                );
                yield* uploadDevice(testDb, clouds);

                const linkChild = yield* Effect.cached(
                    testDb.$client.unsafe('UPDATE accounts SET parent_id = ? WHERE id = ?', [joint.id, wallet.id]).pipe(Effect.orDie)
                );

                yield* unshareAccount(testDb, joint.id).pipe(
                    Effect.provideService(Db.TransactionBoundary, transaction => Effect.andThen(linkChild, transaction))
                );

                expect(yield* countRows(testDb, `accounts WHERE sync_zone = '${PERSONAL_SYNC_ZONE}'`)).toBe(2);
                expect(yield* countRows(testDb, `transactions WHERE sync_zone = '${PERSONAL_SYNC_ZONE}'`)).toBe(3);
            })
        );

        it.effect('moves every account of a batch share to the household and back on a batch unshare', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
                const { joint, wallet } = yield* seedJointHistory;
                const accountIds = [joint.id, wallet.id];

                yield* uploadDevice(testDb, clouds);
                yield* onShareDevice(
                    testDb,
                    Effect.flatMap(HouseholdShareService, service => service.shareAccounts(accountIds))
                );
                yield* uploadDevice(testDb, clouds);

                expectNoRejections(yield* pullHousehold(deviceB, clouds, MEMBER_DEVICE));
                yield* expectTitleZones(deviceB, 'accounts', [
                    ['Joint', HOUSEHOLD_SYNC_ZONE],
                    ['Wallet', HOUSEHOLD_SYNC_ZONE]
                ]);
                expect(yield* countRows(deviceB, `transactions WHERE sync_zone = '${HOUSEHOLD_SYNC_ZONE}'`)).toBe(3);
                yield* expectLedgers(testDb, deviceB);

                yield* onShareDevice(
                    testDb,
                    Effect.flatMap(HouseholdShareService, service => service.unshareAccounts(accountIds))
                );
                yield* uploadDevice(testDb, clouds);

                expectNoRejections(yield* pullHousehold(deviceB, clouds, MEMBER_DEVICE));
                expect(yield* countRows(deviceB, `accounts`)).toBe(0);
                expect(yield* countRows(testDb, `accounts WHERE sync_zone = '${PERSONAL_SYNC_ZONE}'`)).toBe(2);
                expect(yield* countRows(testDb, `transactions WHERE sync_zone = '${PERSONAL_SYNC_ZONE}'`)).toBe(3);
                expect(yield* countRows(testDb, `sync_outbox`)).toBe(0);
                yield* expectLedgers(testDb, deviceB);
            })
        );

        it.effect.each(['upload', 'reverse', 'shuffled'] as const)(
            'converges on the owner second device when the move is delivered in %s order, split and duplicated',
            order =>
                Effect.gen(function* () {
                    const { deviceB, clouds } = yield* shareWithOwnerSecondDevice;
                    const delivery = { order, chunkSize: 2, isDuplicated: true };
                    const results = [
                        ...(yield* pullZones(deviceB, clouds.personal, 'owner-b-personal', [PERSONAL_SYNC_ZONE], delivery)),
                        ...(yield* pullHousehold(deviceB, clouds, 'owner-b-household', delivery)),
                        ...(yield* pullZones(deviceB, clouds.personal, OWNER_DEVICE, [PERSONAL_SYNC_ZONE], delivery))
                    ];

                    yield* reconcileDevice(deviceB);

                    expectNoRejections(results);
                    yield* expectTitleZones(deviceB, 'accounts', JOINT_AND_WALLET);
                    yield* expectTitleZones(deviceB, 'transactions', [...SHARED_TRANSACTIONS, ['Private snack', PERSONAL_SYNC_ZONE]]);
                    expect(yield* countRows(deviceB, `transaction_entries`)).toBe(3);
                    expect(yield* countRows(deviceB, `sync_pending`)).toBe(0);
                    yield* expectLedgers(testDb, deviceB);
                })
        );

        it.effect(
            'queues the new copy of a moved transaction before the removal of the old one when its rejected group is misaligned',
            () =>
                Effect.gen(function* () {
                    const joint = yield* shareJointWithMisalignedGroup('Dinner');

                    yield* unshareAccount(testDb, joint.id);

                    expect(
                        yield* queryRows(
                            testDb,
                            `SELECT o.sync_zone AS zone, o.operation FROM sync_outbox o INNER JOIN transactions t ON t.sync_id = o.sync_id
                        WHERE t.title = 'Dinner' ORDER BY o.id`
                        )
                    ).toEqual([
                        { zone: PERSONAL_SYNC_ZONE, operation: 'SAVE' },
                        { zone: HOUSEHOLD_SYNC_ZONE, operation: 'DELETE' }
                    ]);
                    yield* expectRejectedGroupZone(testDb, PERSONAL_SYNC_ZONE);
                })
        );

        it.effect('moves a rejected group row into the zone of its transaction and uploads it when zones are reconciled', () =>
            Effect.gen(function* () {
                yield* shareJointWithMisalignedGroup('Lunch');

                yield* reconcileDevice(testDb);

                yield* expectRejectedGroupZone(testDb, HOUSEHOLD_SYNC_ZONE);
                expect(
                    yield* queryRows(
                        testDb,
                        `SELECT o.sync_zone AS zone, o.operation AS operation FROM sync_outbox o
                        INNER JOIN transactions t ON t.sync_id = o.sync_id WHERE t.title = 'Lunch'`
                    )
                ).toEqual([{ zone: HOUSEHOLD_SYNC_ZONE, operation: 'SAVE' }]);
            })
        );

        it.effect('uploads a rejected group row moved together with a misplaced tag row when zones are reconciled', () =>
            Effect.gen(function* () {
                const { clouds, joint } = yield* startJointShare(SyncZoneRoleEnum.PARTICIPANT);

                yield* shareAndUpload(testDb, clouds, joint.id);
                yield* insertPersonalRejectedGroup(testDb, 'Dinner');
                yield* testDb.$client.unsafe(
                    `UPDATE transaction_tags SET sync_zone = ? WHERE transaction_id = (SELECT id FROM transactions WHERE title = 'Dinner')`,
                    [PERSONAL_SYNC_ZONE]
                );
                yield* testDb.$client.unsafe(`DELETE FROM sync_outbox`);
                yield* reconcileDevice(testDb);

                yield* expectRejectedGroupZone(testDb, HOUSEHOLD_SYNC_ZONE);
                expect(
                    yield* queryRows(
                        testDb,
                        `SELECT o.sync_zone AS zone, o.changed_columns AS changedColumns FROM sync_outbox o
                        INNER JOIN transactions t ON t.sync_id = o.sync_id WHERE t.title = 'Dinner'`
                    )
                ).toEqual([{ zone: HOUSEHOLD_SYNC_ZONE, changedColumns: '["transaction_rejected_groups"]' }]);
            })
        );

        it.effect('moves the rejected group row of a merged child transaction when zones are reconciled', () =>
            Effect.gen(function* () {
                const { clouds, joint } = yield* startJointShare(SyncZoneRoleEnum.PARTICIPANT);

                yield* shareAndUpload(testDb, clouds, joint.id);
                yield* testDb.$client.unsafe(
                    `DELETE FROM transaction_entries WHERE transaction_id = (SELECT id FROM transactions WHERE title = 'Lunch')`
                );
                yield* testDb.$client.unsafe(
                    `UPDATE transactions SET consolidation_parent_transaction_id = (SELECT id FROM transactions WHERE title = 'Dinner')
                    WHERE title = 'Lunch'`
                );
                yield* refreshAllBalances(testDb);
                yield* insertPersonalRejectedGroup(testDb, 'Lunch');
                yield* reconcileDevice(testDb);

                yield* expectRejectedGroupZone(testDb, HOUSEHOLD_SYNC_ZONE);
            })
        );

        it.effect('moves a local rejected group row with its transaction when the other owner device moves it', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, joint } = yield* startJointShare(SyncZoneRoleEnum.OWNER);

                yield* pullZones(deviceB, clouds.personal, OWNER_DEVICE, [PERSONAL_SYNC_ZONE]);
                yield* insertPersonalRejectedGroup(deviceB, 'Lunch');
                yield* shareAndUpload(testDb, clouds, joint.id);
                yield* pullZones(deviceB, clouds.personal, OWNER_DEVICE, [PERSONAL_SYNC_ZONE]);
                yield* pullHousehold(deviceB, clouds, OWNER_DEVICE);

                yield* expectTitleZones(deviceB, 'transactions', [...SHARED_TRANSACTIONS, ['Private snack', PERSONAL_SYNC_ZONE]]);
                yield* expectRejectedGroupZone(deviceB, HOUSEHOLD_SYNC_ZONE);
            })
        );

        it.effect('shares newly added accounts and leaves archived accounts private with Share everything', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
                const archived = yield* new TestSeedService(testDb).account({ title: 'Archived' });

                yield* seedJointHistory;
                yield* testDb.$client.unsafe('UPDATE accounts SET deleted_at = unixepoch() WHERE id = ?', [archived.id]);
                yield* uploadDevice(testDb, clouds);
                yield* onShareDevice(
                    testDb,
                    Effect.flatMap(HouseholdShareService, service => service.setShareEverything(true))
                );

                const fresh = yield* new TestSeedService(testDb).account({ title: 'Fresh' });

                yield* new TestSeedService(testDb).manualExpense({
                    accountId: fresh.id,
                    amount: 3_000_000,
                    operatedAt: OPERATED_AT,
                    title: 'Fresh spend'
                });
                yield* refreshAllBalances(testDb);
                yield* reconcileDevice(testDb);
                yield* uploadDevice(testDb, clouds);

                expect(yield* countRows(testDb, 'accounts WHERE id = ? AND sync_zone = ?', [archived.id, PERSONAL_SYNC_ZONE])).toBe(1);
                expectNoRejections(yield* pullHousehold(deviceB, clouds, MEMBER_DEVICE));
                yield* expectTitleZones(deviceB, 'accounts', [
                    ['Fresh', HOUSEHOLD_SYNC_ZONE],
                    ['Joint', HOUSEHOLD_SYNC_ZONE],
                    ['Wallet', HOUSEHOLD_SYNC_ZONE]
                ]);
                expect(yield* countRows(deviceB, `transactions WHERE sync_zone = '${HOUSEHOLD_SYNC_ZONE}'`)).toBe(4);
                expect(yield* countRows(testDb, `settings WHERE household_share_everything = 1`)).toBe(1);
                expect(yield* countRows(testDb, `sync_outbox`)).toBe(0);
                yield* expectLedgers(testDb, deviceB);
            })
        );

        it.effect('keeps a transaction created on the owner second device while the account was being shared', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* shareWithOwnerSecondDevice;
                const [secondDeviceJoint] = yield* queryRows<{ readonly id: number }>(
                    deviceB,
                    `SELECT id FROM accounts WHERE title = 'Joint'`
                );

                yield* new TestSeedService(deviceB).manualExpense({
                    accountId: secondDeviceJoint.id,
                    amount: 2_000_000,
                    operatedAt: OPERATED_AT,
                    title: 'Late lunch'
                });
                yield* refreshAllBalances(deviceB);
                yield* uploadDevice(deviceB, clouds);

                for (const round of [1, 2]) {
                    yield* pullZones(testDb, clouds.personal, `owner-a-${round}`, [PERSONAL_SYNC_ZONE]);
                    yield* pullHousehold(testDb, clouds, `owner-a-${round}`);
                    yield* reconcileDevice(testDb);
                    yield* uploadDevice(testDb, clouds);
                    yield* pullZones(deviceB, clouds.personal, `owner-b-${round}`, [PERSONAL_SYNC_ZONE]);
                    yield* pullHousehold(deviceB, clouds, `owner-b-${round}`);
                    yield* reconcileDevice(deviceB);
                    yield* uploadDevice(deviceB, clouds);
                }

                for (const database of [testDb, deviceB]) {
                    expect(
                        yield* queryRows(
                            database,
                            `SELECT title, sync_zone FROM transactions WHERE title <> 'Private snack' ORDER BY title`
                        )
                    ).toEqual([
                        { title: 'Dinner', sync_zone: HOUSEHOLD_SYNC_ZONE },
                        { title: 'Late lunch', sync_zone: HOUSEHOLD_SYNC_ZONE },
                        { title: 'Lunch', sync_zone: HOUSEHOLD_SYNC_ZONE }
                    ]);
                    expect(
                        yield* countRows(
                            database,
                            `transaction_entries WHERE account_id IN (SELECT id FROM accounts WHERE title = 'Joint') AND sync_zone <> '${HOUSEHOLD_SYNC_ZONE}'`
                        )
                    ).toBe(0);
                    expect(yield* countRows(database, `transactions WHERE title = 'Late lunch'`)).toBe(1);
                    yield* expectTitleZones(database, 'accounts', JOINT_AND_WALLET);
                    yield* expectLedgers(database);
                }
            })
        );

        it.effect('finishes an interrupted unshare on the next reconcile', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, joint } = yield* startJointShare(SyncZoneRoleEnum.OWNER);

                yield* shareAndUpload(testDb, clouds, joint.id);
                yield* testDb.$client.unsafe(
                    `CREATE TRIGGER stop_move BEFORE UPDATE OF sync_zone ON transaction_entries BEGIN SELECT RAISE(ABORT, 'interrupted'); END`
                );

                const interrupted = yield* Effect.exit(unshareAccount(testDb, joint.id));

                yield* testDb.$client.unsafe(`DROP TRIGGER stop_move`);
                expect(Exit.isFailure(interrupted)).toBe(true);

                yield* reconcileDevice(testDb);
                yield* uploadDevice(testDb, clouds);
                yield* pullZones(deviceB, clouds.personal, OWNER_DEVICE, [PERSONAL_SYNC_ZONE]);
                yield* pullHousehold(deviceB, clouds, OWNER_DEVICE);
                yield* reconcileDevice(deviceB);

                yield* expectTitleZones(deviceB, 'accounts', [
                    ['Joint', PERSONAL_SYNC_ZONE],
                    ['Wallet', PERSONAL_SYNC_ZONE]
                ]);
                yield* expectTitleZones(deviceB, 'transactions', [
                    ['Dinner', PERSONAL_SYNC_ZONE],
                    ['Lunch', PERSONAL_SYNC_ZONE],
                    ['Private snack', PERSONAL_SYNC_ZONE]
                ]);
            })
        );

        it.effect.each([
            { reason: 'an unsent edit was queued first', limit: 1, zones: [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE] },
            { reason: 'the destination zone is paused', limit: 200, zones: [HOUSEHOLD_SYNC_ZONE] }
        ])('uploads no removal before its destination when $reason', ({ limit, zones }) =>
            Effect.gen(function* () {
                const { clouds, joint } = yield* startJointShare(SyncZoneRoleEnum.PARTICIPANT);

                yield* shareAndUpload(testDb, clouds, joint.id);
                yield* testDb.$client.unsafe(`UPDATE transactions SET title = 'Supper' WHERE title = 'Dinner'`);
                yield* unshareAccount(testDb, joint.id);

                const batch = yield* onShareDevice(
                    testDb,
                    Effect.flatMap(SyncUploadService, service => service.pending(limit, new Set(), zones, null))
                );

                expect(batch.deletions).toEqual([]);
            })
        );
    });
});
