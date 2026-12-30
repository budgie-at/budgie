import { assertStoredBalancesMatchLedger, buildTestDb, TestSeedService } from '@budgie-at/test-kit';
import { buildZoneRemovalStatements, CloudSyncHouseholdService, CloudSyncService } from '@budgie/cloud-sync';
import {
    HOUSEHOLD_SYNC_ZONE,
    PERSONAL_SYNC_ZONE,
    PRECISION,
    SyncDatabaseScopeEnum,
    SyncZoneRegistryRepository,
    SyncZoneRoleEnum
} from '@budgie/contracts';
import { describe, expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    acceptShareThen,
    accessLostEvent,
    HOUSEHOLD_CLOUD_ZONE,
    makeSyncServiceContext,
    onShareDevice,
    OWNER_RECORD_NAME,
    prepareDevice,
    pullZones,
    queryRows,
    refreshAllBalances,
    shareAccount,
    shareDevices,
    syncService,
    testDb,
    uploadDevice
} from '../../harness';
import { OPERATED_AT } from '../../harness/cloud/cloud-fixtures';
import { FakeCloudTransport } from '../../harness/cloud/fake-cloud-transport';
import { ORDERS } from '../../harness/cloud/merge-devices';
import { editsOf, readsOf } from '../../harness/cloud/merge-edits';

import type { DB } from '@budgie/contracts';

type Edits = ReturnType<typeof editsOf>;

const [ownerDb, tabletDb, freshDb] = [await buildTestDb(null), await buildTestDb(null), await buildTestDb(null)];
const PRIVATE_ROWS = `SELECT e.sync_id AS syncId, e.type, e.amount, e.exchange_rate AS rate
    FROM transaction_entries e INNER JOIN accounts a ON a.id = e.account_id WHERE a.title = 'Private' AND e.deleted_at IS NULL ORDER BY e.sync_id`;
let freshDevices = 0;

const transfer = ({ seed, refresh, accountId }: Edits, from: string, to: string, received = 2) =>
    Effect.gen(function* () {
        yield* seed.directTransfer({
            exchangeRate: received / 2,
            operatedAt: OPERATED_AT,
            sourceAccountId: yield* accountId(from),
            sourceAmount: 2 * PRECISION,
            sourceEntryExchangeRate: 1,
            targetAccountId: yield* accountId(to),
            targetAmount: received * PRECISION,
            toIban: null,
            title: 'Pocket money'
        });
        yield* refresh;
    });

const bankRows = (phone: Edits, owner: Edits, exchange: Effect.Effect<void, unknown>) =>
    Effect.gen(function* () {
        yield* phone.bank('tx-expense', { amount: 2 * PRECISION });
        yield* owner.bank('tx-income', { amount: 2 * PRECISION });
        yield* exchange;
    });

const merge: typeof bankRows = (phone, owner, exchange) =>
    Effect.andThen(bankRows(phone, owner, exchange), phone.insertMerge('merge', 'tx-expense', 'tx-income'));

const refund: typeof bankRows = (phone, owner, exchange) =>
    Effect.andThen(bankRows(phone, owner, exchange), phone.mergeRefund('tx-expense', 'tx-income'));

const refundOfShared = (phone: Edits, owner: Edits, exchange: Effect.Effect<void, unknown>) =>
    Effect.gen(function* () {
        yield* owner.seed.bankPairExpense(
            { externalId: 'shared-expense', operatedAt: OPERATED_AT },
            { accountId: yield* owner.accountId('mono-to'), amount: 2 * PRECISION }
        );
        yield* phone.seed.bankPairIncome(
            { externalId: 'own-refund', operatedAt: OPERATED_AT },
            { accountId: yield* phone.accountId(), amount: 2 * PRECISION }
        );
        yield* Effect.forEach([phone, owner], ({ refresh }) => refresh);
        yield* exchange;
        yield* phone.mergeRefund('shared-expense', 'own-refund');
    });

const duplicate = (phone: Edits) =>
    Effect.gen(function* () {
        yield* transfer(phone, 'mono-from', 'mono-to');
        yield* phone.bank('tx-expense', { seconds: 4, amount: 2 * PRECISION, mcc: '4829' });
        yield* phone.consolidate;
    });

const duplicateWithFee = (phone: Edits) =>
    Effect.gen(function* () {
        yield* transfer(phone, 'mono-from', 'mono-to');
        yield* phone.run(
            `INSERT INTO transaction_entries (sync_id, sync_zone, type, account_id, transaction_id, amount, exchange_rate)
            SELECT 'manual-fee', t.sync_zone, 'FEE', t.from_account_id, t.id, ${PRECISION}, 1 FROM transactions t WHERE t.title = 'Pocket money'`
        );
        yield* phone.bank('tx-expense', { seconds: 4, amount: 2 * PRECISION, mcc: '4829' });
        yield* phone.consolidate;
    });

const ledgers = [
    { name: 'a transfer out', balance: -3, halves: 1, write: (phone: Edits) => transfer(phone, 'mono-from', 'mono-to') },
    { name: 'a transfer in', balance: 1, halves: 1, write: (phone: Edits) => transfer(phone, 'mono-to', 'mono-from') },
    {
        name: 'a transfer out to another currency',
        balance: -3,
        halves: 1,
        write: (phone: Edits) => transfer(phone, 'mono-from', 'euro', 3)
    },
    {
        name: 'a transfer in from another currency',
        balance: 2,
        halves: 1,
        write: (phone: Edits) => transfer(phone, 'euro', 'mono-from', 3)
    },
    { name: 'a merged transfer', balance: -3, halves: 0, write: merge },
    { name: 'a transfer counted twice', balance: -3, halves: 0, isMergeEndedForAll: true, write: duplicate },
    { name: 'a transfer counted twice with a fee of its own', balance: -4, halves: 1, isMergeEndedForAll: true, write: duplicateWithFee },
    { name: 'an expense refunded to a shared account', balance: -3, halves: 0, write: refund },
    { name: 'a shared expense refunded here', balance: 1, halves: 0, isMergeEndedForAll: true, write: refundOfShared },
    { name: 'a transfer between shared accounts', balance: -1, halves: 0, write: (phone: Edits) => transfer(phone, 'mono-to', 'euro') }
] as const;

const orders = [
    { order: 'PTpt', delivery: ORDERS[0] },
    { order: 'PpTt', delivery: ORDERS[2] },
    { order: 'PptTt', delivery: ORDERS[0] },
    { order: 'TtPp', delivery: ORDERS[2] }
];

const endings = {
    removed: Effect.flatMap(syncService, service => service.handleZoneChange(accessLostEvent())),
    left: Effect.flatMap(CloudSyncService, service => service.leaveHousehold()),
    stopped: Effect.flatMap(CloudSyncHouseholdService, service => service.stopHouseholdSharing())
};

const start = (write: (typeof ledgers)[number]['write'], delivery: (typeof ORDERS)[number], role = SyncZoneRoleEnum.PARTICIPANT) =>
    Effect.gen(function* () {
        const [household, own, other] = [new FakeCloudTransport(), new FakeCloudTransport(), new FakeCloudTransport()];

        [household, own, other].forEach(cloud => {
            cloud.isStrict = true;
        });
        const mine = { personal: own, household, userName: 'Member Person' };
        const members = [
            { name: 'phone', database: testDb, clouds: mine },
            { name: 'tablet', database: tabletDb, clouds: mine },
            { name: 'owner', database: ownerDb, clouds: { personal: other, household, userName: 'Owner Person' } }
        ];
        const pull = (database: DB, clouds: typeof mine, name: string, zones: readonly string[]) =>
            Effect.gen(function* () {
                for (const zone of zones) {
                    const cloud = zone === HOUSEHOLD_SYNC_ZONE ? clouds.household : clouds.personal;
                    const results = yield* pullZones(database, cloud, `${name}-${zone}`, [zone], delivery);

                    expect(results.flatMap(({ rejected }) => rejected)).toEqual([]);
                }
                yield* assertStoredBalancesMatchLedger(database);
            });
        const exchange = Effect.forEach(
            [1, 2, 3, 4],
            () =>
                Effect.forEach(members, ({ name, database, clouds }) =>
                    Effect.andThen(uploadDevice(database, clouds), pull(database, clouds, name, [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE]))
                ),
            { discard: true }
        );

        yield* Effect.forEach(members, ({ name, database }) =>
            prepareDevice(
                database,
                (name === 'owner') === (role === SyncZoneRoleEnum.OWNER) ? SyncZoneRoleEnum.PARTICIPANT : SyncZoneRoleEnum.OWNER
            )
        );
        yield* Effect.forEach([testDb, tabletDb], database =>
            database.$client.unsafe(`UPDATE sync_zone_registry SET zone_name = ?, owner_name = ? WHERE zone_label = ?`, [
                HOUSEHOLD_CLOUD_ZONE,
                OWNER_RECORD_NAME,
                HOUSEHOLD_SYNC_ZONE
            ])
        );
        const [phone, owner] = [editsOf(testDb), editsOf(ownerDb)];
        const account = yield* new TestSeedService(testDb).account({ title: 'Private' });

        yield* new TestSeedService(testDb).manualExpense({
            accountId: account.id,
            amount: PRECISION,
            operatedAt: OPERATED_AT,
            title: 'Lunch'
        });
        yield* phone.run(`UPDATE accounts SET external_id = 'mono-from'`);
        yield* new TestSeedService(ownerDb).account({ title: 'Shared' });
        yield* owner.run(`UPDATE accounts SET external_id = 'mono-from'`);
        yield* owner.openAccount('euro', 'EUR');
        yield* owner.run(`UPDATE accounts SET external_id = 'mono-to' WHERE external_id = 'mono-from'`);
        yield* Effect.forEach([testDb, ownerDb], refreshAllBalances);
        yield* shareAccount(ownerDb, yield* owner.accountId('mono-to'));
        yield* shareAccount(ownerDb, yield* owner.accountId('euro'));
        yield* exchange;
        yield* write(phone, owner, exchange);
        yield* phone.refresh;
        yield* exchange;

        const steps = (text: string, ending: keyof typeof endings = 'removed') =>
            Effect.forEach(text, step => {
                const [{ name, database, clouds }] = members.filter(member => member.name.startsWith(step.toLowerCase()));

                if (step === step.toUpperCase()) {
                    const end = name === 'phone' ? endings[ending] : endings.removed;

                    return Effect.asVoid(acceptShareThen(makeSyncServiceContext(database), end));
                }

                return Effect.andThen(uploadDevice(database, clouds), pull(database, clouds, name, [PERSONAL_SYNC_ZONE]));
            });
        const openFresh = Effect.gen(function* () {
            yield* prepareDevice(freshDb, SyncZoneRoleEnum.PARTICIPANT);
            yield* freshDb.$client.unsafe(`DELETE FROM sync_zone_registry WHERE zone_label = '${HOUSEHOLD_SYNC_ZONE}'`);
            yield* pull(freshDb, mine, `fresh-${(freshDevices += 1)}`, [PERSONAL_SYNC_ZONE]);
        });

        const rejoin = Effect.forEach([testDb, tabletDb], (database, index) =>
            Effect.andThen(
                onShareDevice(
                    database,
                    Effect.flatMap(SyncZoneRegistryRepository, registry =>
                        registry.upsert({
                            zoneLabel: HOUSEHOLD_SYNC_ZONE,
                            zoneName: HOUSEHOLD_CLOUD_ZONE,
                            ownerName: OWNER_RECORD_NAME,
                            databaseScope: SyncDatabaseScopeEnum.SHARED,
                            role: SyncZoneRoleEnum.PARTICIPANT
                        })
                    )
                ),
                pull(database, mine, `rejoined-${(freshDevices += 1)}-${index}`, [HOUSEHOLD_SYNC_ZONE])
            )
        );

        return { steps, openFresh, household, rejoin, exchange, phone };
    });

const balancesOf = (database: DB) =>
    Effect.map(
        queryRows<{ readonly title: string; readonly amount: number }>(
            database,
            `SELECT a.title, b.amount FROM accounts a INNER JOIN account_balances b ON b.account_id = a.id ORDER BY a.title`
        ),
        rows => Object.fromEntries(rows.map(({ title, amount }) => [title, amount / PRECISION]))
    );

const expectClean = (database: DB) =>
    Effect.gen(function* () {
        expect(yield* readsOf(database).state).toMatchObject({ pending: 0, outbox: [], hollow: 0 });
        yield* assertStoredBalancesMatchLedger(database);
    });

describe('cloud-sync/the household ends for a person with transfers to a shared account', () => {
    shareDevices('a family', it => {
        const rows = ledgers.flatMap(ledger => orders.map(order => ({ ...ledger, ...order })));
        const briefRows = rows.filter(({ order }) => order === 'PpTt');

        it.effect.each(rows)('keeps the private money of $name: $order $delivery', ({ write, balance, halves, order, delivery }) =>
            Effect.gen(function* () {
                const { steps, openFresh, household } = yield* start(write, delivery);
                const before = yield* queryRows(testDb, PRIVATE_ROWS);
                const shared = household.pull(`before-${order}`);

                expect(yield* balancesOf(testDb)).toMatchObject({ Private: balance });
                yield* steps(order);
                yield* steps('ptptpt');
                yield* openFresh;
                expect(household.pull(`after-${order}`)).toEqual(shared);
                for (const database of [testDb, tabletDb, freshDb]) {
                    expect(yield* balancesOf(database)).toEqual({ Private: balance });
                    expect(before).toEqual(expect.arrayContaining([...(yield* queryRows(database, PRIVATE_ROWS))]));
                    expect(
                        yield* queryRows(database, `SELECT id FROM transactions WHERE type = 'TRANSFER' AND deleted_at IS NULL`)
                    ).toHaveLength(halves);
                    yield* expectClean(database);
                }
            })
        );

        it.effect.each(rows.filter(({ write, order }) => write !== duplicateWithFee || order !== 'TtPp'))(
            'keeps a personal copy of $name on every device after leaving: $order $delivery',
            ({ write, order, delivery, ...ledger }) =>
                Effect.gen(function* () {
                    const { steps, openFresh } = yield* start(write, delivery);
                    const before = yield* balancesOf(testDb);

                    yield* steps(order, 'left');
                    yield* steps('ptptpt');
                    yield* openFresh;
                    for (const database of [testDb, tabletDb, freshDb]) {
                        expect(yield* balancesOf(database)).toMatchObject(
                            'isMergeEndedForAll' in ledger ? { Private: ledger.balance } : before
                        );
                        yield* expectClean(database);
                    }
                })
        );

        it.effect.each(briefRows)('keeps a personal copy of $name when the owner stops sharing: $delivery', ({ write, delivery }) =>
            Effect.gen(function* () {
                const { steps, openFresh } = yield* start(write, delivery, SyncZoneRoleEnum.OWNER);
                const before = yield* balancesOf(testDb);

                yield* steps('Pp', 'stopped');
                yield* steps('pp');
                yield* openFresh;
                for (const database of [testDb, freshDb]) {
                    expect(yield* balancesOf(database)).toEqual(before);
                    yield* expectClean(database);
                }
            })
        );

        it.effect.each(briefRows)('needs no other device to keep the private money of $name: $delivery', ({ write, balance, delivery }) =>
            Effect.gen(function* () {
                const { steps, openFresh, phone } = yield* start(write, delivery);

                yield* phone.run(`UPDATE transactions SET comment = 'From the phone'`);
                yield* steps('pTttt');
                yield* openFresh;
                for (const database of [tabletDb, freshDb]) {
                    expect(yield* balancesOf(database)).toEqual({ Private: balance });
                    yield* expectClean(database);
                }
            })
        );

        it.effect.each(briefRows)('joins $name again after coming back: $delivery', ({ write, delivery }) =>
            Effect.gen(function* () {
                const { steps, rejoin, exchange } = yield* start(write, delivery);
                const before = yield* balancesOf(testDb);

                yield* steps('PTptptpt');
                yield* rejoin;
                yield* exchange;
                for (const database of [testDb, tabletDb]) {
                    expect(yield* balancesOf(database)).toEqual(before);
                    yield* expectClean(database);
                }
            })
        );

        it.effect.each(briefRows)('keeps the private money of $name in a backup: $delivery', ({ write, balance, delivery }) =>
            Effect.gen(function* () {
                yield* start(write, delivery);
                yield* Effect.forEach(buildZoneRemovalStatements('', `= '${HOUSEHOLD_SYNC_ZONE}'`), statement =>
                    testDb.$client.unsafe(statement)
                );
                expect(yield* balancesOf(testDb)).toEqual({ Private: balance });
                yield* assertStoredBalancesMatchLedger(testDb);
            })
        );
    });
});
