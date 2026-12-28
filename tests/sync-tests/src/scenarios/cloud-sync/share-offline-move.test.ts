import { assertStoredBalancesMatchLedger, buildTestDb, TestSeedService } from '@budgie-at/test-kit';
import { HouseholdShareService, SyncApplyService } from '@budgie/cloud-sync';
import {
    AccountTypeEnum,
    Db,
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    PRECISION,
    RuleActionTypeEnum,
    SyncRecordTypeEnum,
    SyncZoneRoleEnum
} from '@budgie/contracts';
import { AccountArchiveService, LedgerWorkload } from '@budgie/ledger';
import { describe, expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { isDefined } from '@rnw-community/shared';

import {
    onShareDevice,
    prepareDevice,
    pullZones,
    queryRows,
    refreshAllBalances,
    seedPersonalLedger,
    shareAccount,
    shareDevices,
    testDb,
    uploadDevice
} from '../../harness';
import { applyPulledBatches } from '../../harness/cloud/apply-harness';
import { OPERATED_AT } from '../../harness/cloud/cloud-fixtures';
import { FakeCloudTransport } from '../../harness/cloud/fake-cloud-transport';
import { ORDERS } from '../../harness/cloud/merge-devices';
import { editRecord, openRecord } from '../../harness/cloud/merge-records';
import { countRows } from '../../harness/cloud/share-harness';
import { seedTitleRule } from '../../harness/seed/seed-title-rule';

import type { DB } from '@budgie/contracts';

const [tabletDb, freshDb, bobDb] = [await buildTestDb(null), await buildTestDb(null), await buildTestDb(null)];
const accountRecordType: string = SyncRecordTypeEnum.ACCOUNT;
const [MINE, THEIRS] = ['my-user', 'bob-user'];
const householdFirst = [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE] as const;
const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const zoneOrders = [householdFirst, householdFirst.toReversed()];
const orders = zoneOrders.flatMap(zones => ORDERS.map(delivery => ({ zones, delivery })));
const isKnownGap = ({ zones, delivery, isAccountSame }: Order & { readonly isAccountSame: boolean }) =>
    isAccountSame && zones[0] === HOUSEHOLD_SYNC_ZONE && 'order' in delivery && delivery.order === 'reverse';
const sameIdRows = orders
    .flatMap(order => [true, false].map(isAccountSame => ({ ...order, isAccountSame })))
    .filter(row => !isKnownGap(row));
const archiveLayer = AccountArchiveService.layer.pipe(
    Layer.provide(Layer.succeed(LedgerWorkload, LedgerWorkload.of({ runForeground: effect => effect })))
);

type Order = (typeof orders)[number];

const cases = [
    { steps: ['share', 'sync', 'unshare'], left: { title: 'Joint', zone: PERSONAL_SYNC_ZONE } },
    { steps: ['share', 'upload', 'unshare'], left: { title: 'Joint', zone: PERSONAL_SYNC_ZONE } },
    { steps: ['share', 'sync', 'unshare', 'sync', 'share'], left: { title: 'Joint', zone: HOUSEHOLD_SYNC_ZONE } },
    { steps: ['share', 'upload', 'rename'], left: { title: 'Renamed', zone: HOUSEHOLD_SYNC_ZONE } },
    { steps: ['share', 'upload', 'unshare', 'upload', 'rename'], left: { title: 'Renamed', zone: PERSONAL_SYNC_ZONE } },
    { steps: ['share', 'upload', 'delete'], left: null },
    { steps: ['share', 'sync', 'unshare', 'sync', 'share', 'upload', 'delete'], left: null }
] as const;
const rows = cases.flatMap(each => orders.map(order => ({ ...each, ...order, name: each.steps.join(', ') })));

const seedAccount = (database: DB, title: string, amount: number) =>
    Effect.map(seedPersonalLedger(database, title, amount * PRECISION), ({ id }) => id);

const readDevice = (database: DB) =>
    Effect.gen(function* () {
        yield* assertStoredBalancesMatchLedger(database);

        return {
            accounts: yield* queryRows(
                database,
                `SELECT a.title, a.sync_zone AS zone, b.amount / ${PRECISION} AS amount, (SELECT COUNT(*) FROM transactions t
                    INNER JOIN transaction_entries e ON e.transaction_id = t.id WHERE e.account_id = a.id AND t.sync_zone = a.sync_zone) AS transactions
                FROM accounts a INNER JOIN account_balances b ON b.account_id = a.id ORDER BY a.title, a.sync_zone`
            ),
            transactions: yield* countRows(database, 'transactions'),
            pending: yield* countRows(database, 'sync_pending'),
            outbox: yield* countRows(database, 'sync_outbox')
        };
    });

const expectAccounts = (database: DB, accounts: readonly { readonly title: string; readonly zone: string; readonly amount: number }[]) =>
    Effect.map(readDevice(database), device => {
        expect(device).toEqual({
            accounts: accounts.map(account => ({ ...account, transactions: 1 })),
            transactions: accounts.length,
            pending: 0,
            outbox: 0
        });
    });

const start = ({ zones, delivery }: Order) =>
    Effect.gen(function* () {
        const household = new FakeCloudTransport();
        const myClouds = { personal: new FakeCloudTransport(), household, userName: 'Me' };
        const bobClouds = { personal: new FakeCloudTransport(), household, userName: 'Bob' };

        [household, myClouds.personal, bobClouds.personal].forEach(cloud => {
            cloud.isStrict = true;
        });

        const open = (database: DB, name: string, clouds: typeof myClouds, user: string) => {
            const pull = Effect.forEach(
                zones,
                zone =>
                    Effect.map(
                        pullZones(
                            database,
                            zone === HOUSEHOLD_SYNC_ZONE ? clouds.household : clouds.personal,
                            `${name}-${zone}`,
                            [zone],
                            delivery
                        ),
                        results => {
                            expect(results.flatMap(({ rejected }) => rejected)).toEqual([]);
                        }
                    ),
                { discard: true }
            );
            const upload = uploadDevice(database, clouds);

            return {
                database,
                upload,
                pull,
                sync: Effect.andThen(upload, pull),
                prepare: Effect.andThen(
                    prepareDevice(database, user === MINE ? SyncZoneRoleEnum.OWNER : SyncZoneRoleEnum.PARTICIPANT),
                    database.$client.unsafe('UPDATE settings SET cloud_user_record_name = ?', [user])
                )
            };
        };
        const devices = {
            phone: open(testDb, 'phone', myClouds, MINE),
            tablet: open(tabletDb, 'tablet', myClouds, MINE),
            fresh: open(freshDb, 'fresh', myClouds, MINE),
            bob: open(bobDb, 'bob', bobClouds, THEIRS)
        };

        yield* Effect.forEach(Object.values(devices), ({ prepare }) => prepare);

        return { ...devices, clouds: myClouds };
    });

const unshareAccount = (database: DB, accountId: number) =>
    onShareDevice(
        database,
        Effect.flatMap(HouseholdShareService, service => service.unshareAccount(accountId))
    );

const startJoint = (order: Order) =>
    Effect.gen(function* () {
        const devices = yield* start(order);
        const { phone, tablet } = devices;
        const accountId = yield* seedAccount(testDb, 'Joint', 8);
        const sync = Effect.andThen(phone.sync, tablet.sync);

        yield* sync;

        const steps: Readonly<Record<(typeof cases)[number]['steps'][number], Effect.Effect<unknown, unknown>>> = {
            sync,
            upload: phone.upload,
            share: shareAccount(testDb, accountId),
            unshare: unshareAccount(testDb, accountId),
            rename: testDb.$client.unsafe(`UPDATE accounts SET title = 'Renamed' WHERE id = ?`, [accountId]),
            delete: Effect.flatMap(AccountArchiveService, service => service.deleteById(accountId)).pipe(
                Effect.provide(archiveLayer),
                Effect.provideService(Db, testDb)
            )
        };

        return { ...devices, steps };
    });

const giveSameIds = (database: DB, isAccountSame: boolean) =>
    Effect.gen(function* () {
        const client = database.$client;

        yield* isAccountSame ? client.unsafe(`UPDATE accounts SET sync_id = 'same-account'`) : Effect.void;
        yield* client.unsafe(`UPDATE transactions SET sync_id = 'same-transaction'`);
        yield* client.unsafe(
            `DELETE FROM sync_outbox WHERE sync_id NOT IN (SELECT sync_id FROM accounts UNION SELECT sync_id FROM transactions)`
        );
        yield* client.unsafe(
            `INSERT INTO sync_outbox (record_type, sync_zone, sync_id) SELECT 'Account', sync_zone, sync_id FROM accounts WHERE true
                UNION SELECT 'Transaction', sync_zone, sync_id FROM transactions WHERE true ON CONFLICT DO NOTHING`
        );
    });

describe('cloud-sync/moves the other device did not see', () => {
    shareDevices('one owner', it => {
        it.effect.each(rows)('$name: household or personal first $zones $delivery', ({ steps, left, ...order }) =>
            Effect.gen(function* () {
                const devices = yield* startJoint(order);
                const { phone, tablet, fresh } = devices;

                yield* Effect.forEach(steps, step => devices.steps[step], { discard: true });
                yield* phone.upload;

                for (const { database, sync } of [tablet, fresh, phone]) {
                    yield* sync;
                    yield* sync;
                    yield* expectAccounts(database, left === null ? [] : [{ ...left, amount: -8 }]);
                }
            })
        );

        it.effect.each([
            { name: 'shared', steps: ['share'] },
            { name: 'shared again', steps: ['share', 'sync', 'unshare', 'sync', 'share'] }
        ] as const)('a transaction waits for its account that was $name in the same download', ({ steps }) =>
            Effect.gen(function* () {
                const devices = yield* startJoint(orders[0]);
                const { phone, tablet, clouds } = devices;

                yield* Effect.forEach(steps, step => devices.steps[step], { discard: true });
                yield* phone.upload;

                const records = clouds.household
                    .pull('spy')
                    .flatMap(batch => batch.records)
                    .filter(record => openRecord(record).recordType === 'Transaction');

                yield* onShareDevice(
                    tabletDb,
                    Effect.flatMap(SyncApplyService, service => service.apply({ records, deletions: [] }, true))
                );
                expect(yield* queryRows(tabletDb, `SELECT DISTINCT sync_zone AS zone FROM transactions`)).toEqual([
                    { zone: PERSONAL_SYNC_ZONE }
                ]);
                yield* tablet.sync;
                yield* expectAccounts(tabletDb, [{ title: 'Joint', zone: HOUSEHOLD_SYNC_ZONE, amount: -8 }]);
            })
        );

        it.effect('keeps an account that was shared and un-shared while only the household was downloaded', () =>
            Effect.gen(function* () {
                const { phone, tablet, clouds, steps } = yield* startJoint(orders[0]);
                const download = (zone: 'personal' | 'household') =>
                    onShareDevice(
                        tabletDb,
                        Effect.flatMap(SyncApplyService, service =>
                            Effect.forEach(clouds[zone].pull('held'), batch => service.apply(batch, true), { discard: true })
                        )
                    );

                yield* steps.share;
                yield* phone.upload;
                yield* download('personal');
                clouds.household.pull('held');
                yield* steps.unshare;
                yield* phone.upload;
                yield* download('household');
                yield* onShareDevice(
                    tabletDb,
                    Effect.flatMap(SyncApplyService, service => service.applyAwaited([HOUSEHOLD_SYNC_ZONE], () => Effect.void))
                );
                expect(yield* countRows(tabletDb, 'accounts')).toBe(1);
                expect(yield* countRows(tabletDb, 'transaction_entries')).toBe(1);
                yield* tablet.sync;
                yield* expectAccounts(tabletDb, [{ title: 'Joint', zone: PERSONAL_SYNC_ZONE, amount: -8 }]);
            })
        );

        it.effect.each([
            { name: 'not downloaded', held: null },
            { name: 'held for a newer app', held: '{"schemaVersion":999}' }
        ])('keeps an unsent expense when the account is shared again and its shared copy is $name', ({ held }) =>
            Effect.gen(function* () {
                const { phone, tablet, clouds, steps } = yield* startJoint(orders[0]);

                yield* steps.share;
                yield* steps.sync;
                yield* steps.unshare;
                yield* steps.sync;
                const [{ id: accountId }] = yield* queryRows<{ readonly id: number }>(tabletDb, 'SELECT id FROM accounts');

                yield* new TestSeedService(tabletDb).manualExpense({
                    accountId,
                    amount: 3 * PRECISION,
                    operatedAt: OPERATED_AT,
                    title: 'Unsent'
                });
                yield* refreshAllBalances(tabletDb);
                yield* steps.share;
                yield* phone.upload;
                yield* tabletDb.$client.unsafe(
                    `INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, payload)
                        SELECT ?1, sync_id, 'Account', 'SchemaVersion', ?1, ?2 FROM accounts WHERE ?2 IS NOT NULL`,
                    [HOUSEHOLD_SYNC_ZONE, held]
                );
                yield* onShareDevice(
                    tabletDb,
                    Effect.flatMap(SyncApplyService, service =>
                        Effect.andThen(
                            Effect.forEach(clouds.personal.pull('tablet-personal'), batch => service.apply(batch, true)),
                            service.applyAwaited(isDefined(held) ? householdFirst : [PERSONAL_SYNC_ZONE], () => Effect.void)
                        )
                    )
                );
                expect(yield* countRows(tabletDb, 'transaction_entries')).toBe(2);
                yield* tabletDb.$client.unsafe(`DELETE FROM sync_pending WHERE missing_record_type = 'SchemaVersion'`);
                yield* tablet.pull;
                yield* tablet.sync;
                yield* phone.pull;

                for (const database of [tabletDb, testDb]) {
                    expect((yield* readDevice(database)).accounts).toEqual([
                        { title: 'Joint', zone: HOUSEHOLD_SYNC_ZONE, amount: -11, transactions: 2 }
                    ]);
                }
            })
        );

        it.effect.each(orders)('a live record with a stale mark of a move counts as live: $zones $delivery', order =>
            Effect.gen(function* () {
                const { phone, tablet, clouds, steps } = yield* startJoint(order);

                yield* steps.share;
                yield* steps.sync;
                yield* steps.unshare;
                yield* phone.upload;

                for (const { records } of clouds.personal.pull('spy')) {
                    const live = records.filter(record => ['Account', 'Transaction'].includes(openRecord(record).recordType));

                    clouds.personal.upload(live.map(record => editRecord(record, { movedTo: HOUSEHOLD_SYNC_ZONE }).record));
                }

                yield* tablet.sync;
                yield* expectAccounts(tabletDb, [{ title: 'Joint', zone: PERSONAL_SYNC_ZONE, amount: -8 }]);
            })
        );
    });

    shareDevices('a device that already lost its rows', it => {
        it.effect('gets them back from the stored records at the next start', () =>
            Effect.gen(function* () {
                const { tablet, steps } = yield* startJoint(orders[0]);
                const client = tabletDb.$client;

                yield* tablet.sync;
                yield* steps.sync;
                yield* client.unsafe(
                    `UPDATE sync_record SET payload = json_set(payload, '$.encryptedFields.movedTo', 'household') WHERE record_type IN ('Account', 'Transaction')`
                );
                yield* client.unsafe('DELETE FROM transactions');
                yield* client.unsafe('DELETE FROM accounts');
                yield* client.unsafe('DELETE FROM sync_outbox');
                yield* onShareDevice(
                    tabletDb,
                    Effect.flatMap(SyncApplyService, service => service.resume())
                );
                yield* expectAccounts(tabletDb, [{ title: 'Joint', zone: PERSONAL_SYNC_ZONE, amount: -8 }]);
            })
        );
    });

    shareDevices('a rule', it => {
        it.effect.each(orders)(
            'moves once when it is shared with an account of another person as its new target: $zones $delivery',
            order =>
                Effect.gen(function* () {
                    const { phone, tablet, bob } = yield* start(order);
                    const mineId = yield* seedAccount(testDb, 'Mine', 8);

                    yield* seedTitleRule('Coffee', { type: RuleActionTypeEnum.CONVERT_TO_TRANSFER, accountId: mineId });
                    yield* shareAccount(bobDb, yield* seedAccount(bobDb, 'Bobs', 3));
                    yield* Effect.forEach([bob, phone, tablet], ({ sync }) => sync);
                    yield* shareAccount(testDb, mineId);
                    yield* testDb.$client.unsafe(`UPDATE rule_actions SET account_id = (SELECT id FROM accounts WHERE title = 'Bobs')`);
                    yield* Effect.forEach([phone, tablet, phone, tablet], ({ sync }) => sync);

                    for (const database of [testDb, tabletDb]) {
                        expect(
                            yield* queryRows(
                                database,
                                `SELECT r.sync_zone AS zone, a.title FROM rules r INNER JOIN rule_actions t ON t.rule_id = r.id
                                INNER JOIN accounts a ON a.id = t.account_id WHERE r.enabled = 1 AND r.deleted_at IS NULL`
                            )
                        ).toEqual([{ zone: HOUSEHOLD_SYNC_ZONE, title: 'Bobs' }]);
                    }
                })
        );
    });

    shareDevices('the same id on accounts of two people', it => {
        it.effect.each(sameIdRows)('keeps both, account id shared: $isAccountSame $zones $delivery', ({ isAccountSame, ...order }) =>
            Effect.gen(function* () {
                const { phone, tablet, fresh, bob } = yield* start(order);
                const mine = [phone, tablet, fresh];

                yield* seedAccount(testDb, 'Mine', 8);
                const bobAccountId = yield* seedAccount(bobDb, 'Bobs', 3);

                yield* giveSameIds(testDb, isAccountSame);
                yield* giveSameIds(bobDb, isAccountSame);
                yield* phone.sync;
                yield* tablet.sync;
                yield* bob.sync;
                yield* shareAccount(bobDb, bobAccountId);
                yield* bob.sync;
                yield* bobDb.$client.unsafe(`UPDATE accounts SET title = 'Bobs too'`);
                yield* bob.sync;

                for (const { database, sync } of [...mine, ...mine]) {
                    yield* sync;
                    yield* expectAccounts(database, [
                        { title: 'Bobs too', zone: HOUSEHOLD_SYNC_ZONE, amount: -3 },
                        { title: 'Mine', zone: PERSONAL_SYNC_ZONE, amount: -8 }
                    ]);
                }

                yield* unshareAccount(bobDb, bobAccountId);
                yield* bob.sync;

                for (const { database, sync } of mine) {
                    yield* sync;
                    yield* expectAccounts(database, [{ title: 'Mine', zone: PERSONAL_SYNC_ZONE, amount: -8 }]);
                }

                yield* expectAccounts(bobDb, [{ title: 'Bobs too', zone: PERSONAL_SYNC_ZONE, amount: -3 }]);
            })
        );

        it.effect.each(orders)('keeps both when the second person shares too: $zones $delivery', order =>
            Effect.gen(function* () {
                const { phone, tablet, fresh, bob } = yield* start(order);
                const everyone = [phone, bob, tablet];
                const mineId = yield* seedAccount(testDb, 'Mine', 8);
                const bobAccountId = yield* seedAccount(bobDb, 'Bobs', 3);

                yield* giveSameIds(testDb, false);
                yield* giveSameIds(bobDb, false);
                yield* Effect.forEach(everyone, ({ sync }) => sync);
                yield* shareAccount(bobDb, bobAccountId);
                yield* Effect.forEach([bob, ...everyone], ({ sync }) => sync);
                yield* shareAccount(testDb, mineId);
                yield* Effect.forEach([...everyone, ...everyone, fresh, fresh], ({ sync }) => sync);

                for (const { database } of [...everyone, fresh]) {
                    yield* expectAccounts(database, [
                        { title: 'Bobs', zone: HOUSEHOLD_SYNC_ZONE, amount: -3 },
                        { title: 'Mine', zone: HOUSEHOLD_SYNC_ZONE, amount: -8 }
                    ]);
                }

                yield* unshareAccount(testDb, mineId);
                yield* Effect.forEach([...everyone, ...everyone, fresh, fresh], ({ sync }) => sync);
                yield* expectAccounts(bobDb, [{ title: 'Bobs', zone: HOUSEHOLD_SYNC_ZONE, amount: -3 }]);

                for (const { database } of [phone, tablet, fresh]) {
                    yield* expectAccounts(database, [
                        { title: 'Bobs', zone: HOUSEHOLD_SYNC_ZONE, amount: -3 },
                        { title: 'Mine', zone: PERSONAL_SYNC_ZONE, amount: -8 }
                    ]);
                }
            })
        );

        it.effect.each(orders.flatMap(order => ['nothing', 'account', 'household'].map(early => ({ ...order, early }))))(
            'keeps my debt and my undone merge when I share second, arrives early: $early $zones $delivery',
            ({ early, ...order }) =>
                Effect.gen(function* () {
                    const { phone, tablet, fresh, bob, clouds } = yield* start(order);
                    const seed = new TestSeedService(testDb);
                    const mineId = yield* seedAccount(testDb, 'Mine', 8);
                    const bobAccountId = yield* seedAccount(bobDb, 'Bobs', 3);

                    yield* giveSameIds(testDb, false);
                    yield* giveSameIds(bobDb, false);
                    yield* seedAccount(testDb, 'Cash', 8);

                    const [cash, mine] = yield* queryRows<{ readonly id: number }>(testDb, 'SELECT id FROM transactions ORDER BY title');
                    const debt = yield* seed.account({ title: 'Debt', type: AccountTypeEnum.DEBT });

                    yield* seed.debtEvent(mine.id, debt.id, PRECISION);
                    yield* seed.rejectedGroup([mine.id, cash.id]);
                    yield* Effect.forEach([phone, bob, tablet], ({ sync }) => sync);
                    yield* shareAccount(bobDb, bobAccountId);
                    yield* Effect.forEach([bob, phone, bob, tablet], ({ sync }) => sync);
                    yield* shareAccount(testDb, mineId);
                    yield* phone.upload;

                    if (early !== 'nothing') {
                        yield* onShareDevice(
                            tabletDb,
                            applyPulledBatches(clouds.household, 'tablet-early', {}, ({ records }) => ({
                                records: records.filter(
                                    record => early === 'household' || openRecord(record).recordType === accountRecordType
                                ),
                                deletions: []
                            }))
                        );
                        yield* tablet.upload;
                        yield* tablet.upload;
                    }

                    yield* Effect.forEach([tablet, phone, tablet, phone, bob, fresh, fresh], ({ sync }) => sync);

                    for (const database of [testDb, tabletDb, freshDb]) {
                        yield* assertStoredBalancesMatchLedger(database);
                        expect(
                            yield* queryRows(
                                database,
                                `SELECT t.title, t.sync_zone AS zone, (SELECT COUNT(*) FROM debt_events d WHERE d.transaction_id = t.id) AS debts,
                                    (SELECT COUNT(*) FROM transaction_rejected_groups g, json_each(g.member_sync_ids) m
                                        INNER JOIN transactions o ON o.sync_id = m.value AND o.title <> 'Bobs lunch'
                                        WHERE g.transaction_id = t.id) AS separated,
                                    (SELECT COUNT(*) FROM transaction_entries e WHERE e.transaction_id = t.id) AS entries
                                FROM transactions t ORDER BY t.title`
                            )
                        ).toEqual([
                            { title: 'Bobs lunch', zone: HOUSEHOLD_SYNC_ZONE, debts: 0, separated: 0, entries: 1 },
                            { title: 'Cash lunch', zone: PERSONAL_SYNC_ZONE, debts: 0, separated: 2, entries: 1 },
                            { title: 'Mine lunch', zone: HOUSEHOLD_SYNC_ZONE, debts: 1, separated: 2, entries: 1 }
                        ]);
                        expect(yield* countRows(database, 'sync_pending')).toBe(0);
                    }
                })
        );

        it.effect('keeps my unsent transfer to their account when they stop sharing it', () =>
            Effect.gen(function* () {
                const { phone, bob } = yield* start(orders[0]);

                yield* seedAccount(testDb, 'Mine', 8);
                const bobAccountId = yield* seedAccount(bobDb, 'Bobs', 3);

                yield* giveSameIds(testDb, true);
                yield* giveSameIds(bobDb, true);
                yield* phone.sync;
                yield* shareAccount(bobDb, bobAccountId);
                yield* bob.sync;
                yield* phone.sync;

                const seed = new TestSeedService(testDb);
                const wallet = yield* seed.account({ title: 'Wallet' });
                const [bobs] = yield* queryRows<{ readonly id: number }>(testDb, `SELECT id FROM accounts WHERE title = 'Bobs'`);

                yield* seed.directTransfer({
                    exchangeRate: 1,
                    operatedAt: OPERATED_AT,
                    sourceAccountId: wallet.id,
                    sourceAmount: PRECISION,
                    sourceEntryExchangeRate: 1,
                    targetAccountId: bobs.id,
                    targetAmount: PRECISION,
                    toIban: null
                });
                yield* refreshAllBalances(testDb);
                yield* unshareAccount(bobDb, bobAccountId);
                yield* bob.sync;
                yield* Effect.andThen(phone.pull, phone.sync);

                expect(
                    yield* queryRows(
                        testDb,
                        `SELECT a.title, b.amount / ${PRECISION} AS amount FROM accounts a INNER JOIN account_balances b ON b.account_id = a.id ORDER BY 1`
                    )
                ).toEqual([
                    { title: 'Mine', amount: -8 },
                    { title: 'Wallet', amount: -1 }
                ]);
            })
        );

        it.effect('keeps both when the stored copy of theirs was cleared by a restore', () =>
            Effect.gen(function* () {
                const { phone, bob, clouds } = yield* start(orders[0]);

                yield* seedAccount(testDb, 'Mine', 8);
                const bobAccountId = yield* seedAccount(bobDb, 'Bobs', 3);

                yield* giveSameIds(testDb, false);
                yield* giveSameIds(bobDb, false);
                yield* phone.upload;
                yield* shareAccount(bobDb, bobAccountId);
                yield* bob.sync;
                yield* pullZones(tabletDb, clouds.household, 'tablet-household', [HOUSEHOLD_SYNC_ZONE]);
                yield* tabletDb.$client.unsafe(`UPDATE sync_record SET payload = NULL WHERE sync_id = 'same-transaction'`);
                yield* pullZones(tabletDb, clouds.personal, 'tablet-personal', [PERSONAL_SYNC_ZONE]);
                yield* expectAccounts(tabletDb, [
                    { title: 'Bobs', zone: HOUSEHOLD_SYNC_ZONE, amount: -3 },
                    { title: 'Mine', zone: PERSONAL_SYNC_ZONE, amount: -8 }
                ]);
            })
        );

        it.effect.each(orders)(
            'keeps my transaction when theirs with the same id was deleted on an account I never saw: $zones $delivery',
            order =>
                Effect.gen(function* () {
                    const { phone, tablet, bob } = yield* start(order);

                    yield* seedAccount(testDb, 'Mine', 8);
                    const bobAccountId = yield* seedAccount(bobDb, 'Bobs', 3);

                    yield* giveSameIds(testDb, false);
                    yield* giveSameIds(bobDb, false);
                    yield* shareAccount(bobDb, bobAccountId);
                    yield* bob.sync;
                    yield* bobDb.$client.unsafe('DELETE FROM transaction_entries');
                    yield* bobDb.$client.unsafe('UPDATE transactions SET deleted_at = 1');
                    yield* refreshAllBalances(bobDb);
                    yield* bob.sync;
                    yield* unshareAccount(bobDb, bobAccountId);
                    yield* bob.sync;
                    yield* Effect.forEach([phone, tablet, phone, tablet], ({ sync }) => sync);

                    for (const database of [testDb, tabletDb]) {
                        expect(
                            yield* queryRows(
                                database,
                                `SELECT t.sync_zone AS zone, t.deleted_at AS deletedAt, b.amount / ${PRECISION} AS balance FROM transactions t
                                INNER JOIN transaction_entries e ON e.transaction_id = t.id
                                INNER JOIN account_balances b ON b.account_id = e.account_id WHERE t.title = 'Mine lunch'`
                            )
                        ).toEqual([{ zone: PERSONAL_SYNC_ZONE, deletedAt: null, balance: -8 }]);
                    }
                })
        );

        it.effect.each([
            ...orders.flatMap(order => ['known', 'unknown'].map(owner => ({ ...order, owner, isAccountSame: false }))),
            ...sameIdRows.filter(({ isAccountSame }) => isAccountSame).map(row => ({ ...row, owner: 'known' }))
        ])(
            'keeps my transfer private when theirs goes to the same shared account of mine: $owner owner, source id shared: $isAccountSame $zones $delivery',
            ({ owner, isAccountSame, ...order }) =>
                Effect.gen(function* () {
                    const { phone, fresh, bob, clouds } = yield* start(order);
                    const seed = new TestSeedService(testDb);
                    const joint = yield* seed.account({ title: 'Joint' });
                    const mine = yield* seed.account({ title: 'Mine' });
                    const transfer = (device: DB, sourceAccountId: number, targetAccountId: number) =>
                        new TestSeedService(device).directTransfer({
                            exchangeRate: 1,
                            operatedAt: OPERATED_AT,
                            sourceAccountId,
                            sourceAmount: PRECISION,
                            sourceEntryExchangeRate: 1,
                            targetAccountId,
                            targetAmount: PRECISION,
                            toIban: null,
                            title: 'To the joint account'
                        });
                    const shareSourceId = (device: DB, title: string) =>
                        isAccountSame
                            ? device.$client.unsafe(`UPDATE accounts SET sync_id = 'same-source' WHERE title = ?`, [title])
                            : Effect.void;

                    yield* shareAccount(testDb, joint.id);
                    yield* transfer(testDb, mine.id, joint.id);
                    yield* shareSourceId(testDb, 'Mine');
                    yield* giveSameIds(testDb, false);
                    yield* refreshAllBalances(testDb);
                    yield* phone.sync;

                    const bobAccount = yield* new TestSeedService(bobDb).account({ title: 'Bobs' });

                    yield* shareSourceId(bobDb, 'Bobs');
                    yield* giveSameIds(bobDb, false);
                    yield* shareAccount(bobDb, bobAccount.id);
                    yield* bob.sync;
                    const [{ id }] = yield* queryRows<{ readonly id: number }>(bobDb, `SELECT id FROM accounts WHERE title = 'Joint'`);

                    yield* bobDb.$client.unsafe('DELETE FROM transactions');
                    yield* transfer(bobDb, bobAccount.id, id);
                    yield* giveSameIds(bobDb, false);
                    yield* refreshAllBalances(bobDb);
                    yield* bob.sync;

                    if (owner === 'unknown') {
                        for (const { records } of clouds.household.pull('legacy')) {
                            const accounts = records.filter(record => openRecord(record).recordType === 'Account');

                            clouds.household.upload(accounts.map(record => editRecord(record, { ownerId: null }).record));
                        }
                    }

                    yield* testDb.$client.unsafe(
                        `UPDATE transactions SET comment = 'only for me' WHERE sync_zone = '${PERSONAL_SYNC_ZONE}'`
                    );
                    yield* phone.pull;
                    yield* phone.sync;

                    expect(yield* encodeJson(clouds.household.pull('spy'))).not.toContain('only for me');
                    expect(yield* queryRows(testDb, `SELECT sync_zone AS zone FROM transactions WHERE comment = 'only for me'`)).toEqual([
                        { zone: PERSONAL_SYNC_ZONE }
                    ]);

                    yield* assertStoredBalancesMatchLedger(testDb);

                    if (isAccountSame) {
                        return;
                    }

                    yield* fresh.pull;
                    expect(yield* queryRows(freshDb, 'SELECT sync_zone AS zone FROM transactions ORDER BY 1')).toEqual([
                        { zone: HOUSEHOLD_SYNC_ZONE },
                        { zone: PERSONAL_SYNC_ZONE }
                    ]);
                    yield* assertStoredBalancesMatchLedger(freshDb);
                })
        );

        it.effect.each(orders)('keeps a private comment private when their transfer has the same id: $zones $delivery', order =>
            Effect.gen(function* () {
                const { phone, bob, clouds } = yield* start(order);

                yield* seedAccount(testDb, 'Mine', 8);
                yield* giveSameIds(testDb, false);
                yield* shareAccount(testDb, (yield* new TestSeedService(testDb).account({ title: 'Joint' })).id);
                yield* phone.sync;
                const bobAccount = yield* new TestSeedService(bobDb).account({ title: 'Bobs' });

                yield* shareAccount(bobDb, bobAccount.id);
                yield* bob.sync;
                const [joint] = yield* queryRows<{ readonly id: number }>(bobDb, `SELECT id FROM accounts WHERE title = 'Joint'`);

                yield* new TestSeedService(bobDb).directTransfer({
                    exchangeRate: 1,
                    operatedAt: OPERATED_AT,
                    sourceAccountId: bobAccount.id,
                    sourceAmount: PRECISION,
                    sourceEntryExchangeRate: 1,
                    targetAccountId: joint.id,
                    targetAmount: PRECISION,
                    toIban: null,
                    title: 'To the joint account'
                });
                yield* giveSameIds(bobDb, false);
                yield* refreshAllBalances(bobDb);
                yield* bob.sync;
                yield* testDb.$client.unsafe(`UPDATE transactions SET comment = 'only for me' WHERE title = 'Mine lunch'`);
                yield* phone.pull;
                yield* phone.sync;

                expect(yield* encodeJson(clouds.household.pull('spy'))).not.toContain('only for me');
                expect(yield* queryRows(testDb, `SELECT sync_zone AS zone FROM transactions WHERE title = 'Mine lunch'`)).toEqual([
                    { zone: PERSONAL_SYNC_ZONE }
                ]);
            })
        );
    });
});
