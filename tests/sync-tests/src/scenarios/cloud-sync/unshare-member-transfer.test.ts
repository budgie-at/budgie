import { assertStoredBalancesMatchLedger, buildTestDb, TestSeedService } from '@budgie-at/test-kit';
import { HouseholdShareService, SyncApplyService } from '@budgie/cloud-sync';
import { HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, PRECISION, SyncZoneRoleEnum } from '@budgie/contracts';
import { describe, expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    onDevice,
    onShareDevice,
    prepareDevice,
    pullZones,
    queryRows,
    refreshAllBalances,
    shareAccount,
    shareDevices,
    testDb,
    uploadDevice
} from '../../harness';
import { reapplyAutomation, syncIdsOf } from '../../harness/cloud/automation-harness';
import { OPERATED_AT } from '../../harness/cloud/cloud-fixtures';
import { FakeCloudTransport } from '../../harness/cloud/fake-cloud-transport';
import { ORDERS } from '../../harness/cloud/merge-devices';
import { editsOf, readsOf } from '../../harness/cloud/merge-edits';

import type { DB } from '@budgie/contracts';

const [memberDb, tabletDb, freshDb] = [await buildTestDb(null), await buildTestDb(null), await buildTestDb(null)];
let freshDevices = 0;
const [PRIVATE, SHARED] = ['Private', 'Shared'];
const householdFirst = [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE] as const;
const orders = [householdFirst, householdFirst.toReversed()].flatMap(zones => ORDERS.map(delivery => ({ zones, delivery })));
const directions = [
    { payer: 'owner', isIncoming: false },
    { payer: 'owner', isIncoming: true },
    { payer: 'member', isIncoming: false },
    { payer: 'member', isIncoming: true }
] as const;
const rows = directions.flatMap(direction => orders.map(order => ({ ...direction, ...order })));
const endings = ['un-shared', 'un-shared before the upload', 'deleted'] as const;
const extremes = orders.filter(({ delivery }) => delivery === ORDERS[0] || delivery === ORDERS[2]);
const briefRows = rows.filter(({ delivery }) => extremes.some(order => order.delivery === delivery));
const households = (['owner', 'member'] as const).flatMap(payer => extremes.map(order => ({ payer, ...order })));

interface HouseholdInterface {
    readonly payer: 'owner' | 'member';
    readonly zones: (typeof orders)[number]['zones'];
    readonly delivery: (typeof orders)[number]['delivery'];
    readonly hasUserName?: boolean;
}

const LIVE_TRANSFER = `type = 'TRANSFER' AND deleted_at IS NULL AND consolidation_parent_transaction_id IS NULL`;

const start = ({ payer, zones, delivery, hasUserName = true }: HouseholdInterface) =>
    Effect.gen(function* () {
        const household = new FakeCloudTransport();
        const isOwnerPaying = payer === 'owner';
        const role = isOwnerPaying ? SyncZoneRoleEnum.OWNER : SyncZoneRoleEnum.PARTICIPANT;
        const otherRole = isOwnerPaying ? SyncZoneRoleEnum.PARTICIPANT : SyncZoneRoleEnum.OWNER;
        const payerClouds = { personal: new FakeCloudTransport(), household };
        const otherClouds = { personal: new FakeCloudTransport(), household };
        const devices = [
            { name: 'phone', database: testDb, clouds: payerClouds },
            { name: 'tablet', database: tabletDb, clouds: payerClouds },
            { name: 'other', database: memberDb, clouds: otherClouds }
        ];
        const prepare = (database: DB, ownRole: SyncZoneRoleEnum, userName: string) =>
            Effect.andThen(
                prepareDevice(database, ownRole),
                database.$client.unsafe(`UPDATE settings SET cloud_user_record_name = NULLIF(?, '')`, [hasUserName ? userName : ''])
            );
        const pull = (database: DB, clouds: typeof payerClouds, name: string) =>
            Effect.gen(function* () {
                const results = yield* Effect.forEach(zones, zone =>
                    pullZones(
                        database,
                        zone === HOUSEHOLD_SYNC_ZONE ? clouds.household : clouds.personal,
                        `${name}-${zone}`,
                        [zone],
                        delivery
                    )
                );

                expect(results.flat().flatMap(({ rejected }) => rejected)).toEqual([]);
                yield* onDevice(
                    database,
                    Effect.flatMap(SyncApplyService, service =>
                        service.enqueueOwnerTransfers(results.flat().flatMap(({ ownerTransferRetries }) => ownerTransferRetries))
                    )
                );
                yield* assertStoredBalancesMatchLedger(database);
            });
        const exchange = Effect.forEach(
            [1, 2, 3, 4],
            () =>
                Effect.forEach(devices, ({ name, database, clouds }) =>
                    Effect.andThen(uploadDevice(database, clouds), pull(database, clouds, name))
                ),
            { discard: true }
        );
        const balancesOf = (database: DB) =>
            queryRows<{ readonly title: string; readonly amount: number }>(
                database,
                `SELECT a.title, b.amount FROM accounts a INNER JOIN account_balances b ON b.account_id = a.id ORDER BY a.title`
            ).pipe(Effect.map(balances => Object.fromEntries(balances.map(({ title, amount }) => [title, amount / PRECISION]))));
        const expectDevice = (database: DB, balances: Readonly<Record<string, number>>, transfers: number) =>
            Effect.gen(function* () {
                expect(yield* balancesOf(database)).toEqual(balances);
                expect(yield* readsOf(database).state).toMatchObject({ pending: 0, outbox: [], hollow: 0 });
                expect(yield* queryRows(database, `SELECT id FROM transactions WHERE ${LIVE_TRANSFER}`)).toHaveLength(transfers);
                yield* assertStoredBalancesMatchLedger(database);
            });
        const openFresh = Effect.suspend(() =>
            Effect.andThen(prepare(freshDb, role, 'payer'), pull(freshDb, payerClouds, `fresh-${(freshDevices += 1)}`))
        );
        const expectPayer = (own: Readonly<Record<string, number>>, transfers = 1) =>
            Effect.gen(function* () {
                yield* openFresh;
                yield* Effect.forEach([testDb, tabletDb, freshDb], database => expectDevice(database, own, transfers));
            });
        const expectFamily = (own: Readonly<Record<string, number>>, others: Readonly<Record<string, number>>) =>
            Effect.andThen(expectPayer(own), expectDevice(memberDb, others, 1));
        const otherAccountId = Effect.map(
            queryRows<{ readonly id: number }>(memberDb, `SELECT id FROM accounts WHERE title = ?`, [SHARED]),
            ([{ id }]) => id
        );

        yield* prepare(testDb, role, 'payer');
        yield* prepare(tabletDb, role, 'payer');
        yield* prepare(memberDb, otherRole, 'other');
        const own = yield* new TestSeedService(testDb).account({ title: PRIVATE });

        yield* testDb.$client.unsafe(`UPDATE accounts SET external_id = 'mono-from'`);

        yield* new TestSeedService(testDb).manualExpense({
            accountId: own.id,
            amount: PRECISION,
            operatedAt: OPERATED_AT,
            title: 'Lunch'
        });
        const shared = yield* new TestSeedService(memberDb).account({ title: SHARED });

        yield* memberDb.$client.unsafe(`UPDATE accounts SET external_id = 'mono-to'`);

        yield* new TestSeedService(memberDb).manualExpense({
            accountId: shared.id,
            amount: 4 * PRECISION,
            operatedAt: OPERATED_AT,
            title: 'Bakery visit'
        });
        yield* Effect.forEach([testDb, memberDb], refreshAllBalances);
        yield* shareAccount(memberDb, shared.id);
        yield* exchange;

        return {
            exchange,
            openFresh,
            balancesOf,
            expectDevice,
            expectPayer,
            expectFamily,
            unshare: Effect.flatMap(otherAccountId, id =>
                onShareDevice(
                    memberDb,
                    Effect.flatMap(HouseholdShareService, service => service.unshareAccount(id))
                )
            ),
            share: Effect.flatMap(otherAccountId, id => shareAccount(memberDb, id))
        };
    });

const transfer = (database: DB, isIncoming: boolean, title = 'Pocket money') =>
    Effect.gen(function* () {
        const { seed, refresh, accountId } = editsOf(database);
        const [own, other] = [yield* accountId('mono-from'), yield* accountId('mono-to')];

        yield* seed.directTransfer({
            exchangeRate: 1,
            operatedAt: OPERATED_AT,
            sourceAccountId: isIncoming ? other : own,
            sourceAmount: 2 * PRECISION,
            sourceEntryExchangeRate: 1,
            targetAccountId: isIncoming ? own : other,
            targetAmount: 2 * PRECISION,
            toIban: null,
            title
        });
        yield* refresh;
    });

const startWithTransfer = ({ isIncoming, ...household }: HouseholdInterface & { readonly isIncoming: boolean }) =>
    Effect.gen(function* () {
        const family = yield* start(household);

        yield* transfer(testDb, isIncoming);
        yield* family.exchange;

        return {
            ...family,
            own: { [PRIVATE]: isIncoming ? 1 : -3 },
            other: { [SHARED]: isIncoming ? -6 : -2 }
        };
    });

const readEverything = (database: DB) =>
    Effect.gen(function* () {
        const tables = yield* queryRows<{ readonly name: string }>(
            database,
            `SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE '%VIRTUAL%'`
        );

        return yield* Effect.forEach(tables, ({ name }) =>
            Effect.map(
                queryRows(database, `SELECT * FROM "${name}" ${name === 'sync_record' ? 'WHERE payload IS NOT NULL' : ''}`),
                content => ({ name, content: JSON.stringify(content) })
            )
        );
    });

describe('cloud-sync/un-sharing the account at the other end of a transfer between two people', () => {
    shareDevices('a family', it => {
        it.effect.each(rows)('keeps the private half: %j', row =>
            Effect.gen(function* () {
                const { exchange, expectFamily, unshare, share, own, other } = yield* startWithTransfer(row);

                yield* expectFamily({ ...own, ...other }, other);
                yield* unshare;
                yield* exchange;
                yield* expectFamily(own, other);
                yield* share;
                yield* exchange;
                yield* expectFamily({ ...own, ...other }, other);
                yield* unshare;
                yield* exchange;
                yield* expectFamily(own, other);
            })
        );

        it.effect.each(briefRows)('leaves nothing of the other account behind: %j', row =>
            Effect.gen(function* () {
                const { exchange, expectPayer, unshare, own } = yield* startWithTransfer(row);
                const traces = yield* queryRows<{ readonly trace: string }>(
                    memberDb,
                    `SELECT sync_id AS trace FROM accounts UNION SELECT title FROM accounts UNION SELECT sync_id FROM transaction_entries
                    UNION SELECT title FROM transactions WHERE type <> 'TRANSFER' UNION SELECT sync_id FROM transactions WHERE type <> 'TRANSFER'`
                );

                yield* unshare;
                yield* exchange;
                yield* expectPayer(own);
                for (const database of [testDb, tabletDb, freshDb]) {
                    const found = (yield* readEverything(database)).flatMap(({ name, content }) =>
                        traces.filter(({ trace }) => content.includes(trace)).map(({ trace }) => `${name}: ${trace}`)
                    );

                    expect(found).toEqual([]);
                }
            })
        );

        it.effect.each(briefRows)('keeps the half after the other person deletes the account: %j', row =>
            Effect.gen(function* () {
                const { exchange, expectPayer, own } = yield* startWithTransfer(row);

                yield* editsOf(memberDb).deleteAccount('mono-to');
                yield* exchange;
                yield* expectPayer(own);
            })
        );

        it.effect.each(briefRows)('leaves the half alone in merges and rules, and lets it be deleted: %j', row =>
            Effect.gen(function* () {
                const { exchange, expectPayer, unshare, own } = yield* startWithTransfer(row);
                const phone = editsOf(testDb);
                const bank = row.isIncoming ? 'tx-expense' : 'mono-income';

                yield* unshare;
                yield* exchange;
                yield* phone.seed[row.isIncoming ? 'bankPairExpense' : 'bankPairIncome'](
                    { externalId: bank, operatedAt: OPERATED_AT },
                    { accountId: yield* phone.accountId(), amount: 2 * PRECISION }
                );
                yield* phone.refresh;
                yield* phone.consolidate;
                yield* reapplyAutomation(testDb, yield* syncIdsOf(testDb, 'transactions'));
                yield* exchange;
                yield* expectPayer({ [PRIVATE]: own[PRIVATE] + (row.isIncoming ? -2 : 2) });
                yield* readsOf(testDb).expectState({ links: [], merges: [] });
                yield* editsOf(tabletDb).removeNamed('Pocket money');
                yield* exchange;
                yield* expectPayer({ [PRIVATE]: row.isIncoming ? -3 : 1 }, 0);
            })
        );

        it.effect.each(households.flatMap(household => endings.map(ending => ({ ...household, ending }))))(
            'keeps the money of merges with the other account: %j',
            ({ ending, ...household }) =>
                Effect.gen(function* () {
                    const { exchange, expectPayer, unshare } = yield* start(household);
                    const phone = editsOf(testDb);
                    const mergeWith = (expense: string, other: string) =>
                        phone.insertMerge(`merge-${expense}`, expense, other).pipe(Effect.andThen(phone.refresh));

                    yield* transfer(testDb, false);
                    yield* phone.bank('tx-expense-3', { seconds: 4, amount: 2 * PRECISION, mcc: '4829' });
                    yield* phone.consolidate;
                    yield* Effect.forEach(['tx-expense-1', 'tx-expense-2'], (name, index) =>
                        phone.bank(name, { seconds: index, amount: PRECISION })
                    );
                    yield* Effect.forEach(['tx-income-1', 'tx-income-2'], (name, index) =>
                        editsOf(memberDb).bank(name, { seconds: index, amount: PRECISION })
                    );
                    yield* exchange;
                    yield* mergeWith('tx-expense-1', 'tx-income-1');
                    yield* mergeWith('tx-expense-2', 'tx-income-2');
                    yield* ending === 'un-shared before the upload' ? Effect.void : exchange;
                    const [{ amount }] = yield* queryRows<{ readonly amount: number }>(
                        testDb,
                        `SELECT b.amount FROM account_balances b INNER JOIN accounts a ON a.id = b.account_id WHERE a.title = ?`,
                        [PRIVATE]
                    );

                    expect((yield* readsOf(testDb).state).merges).toHaveLength(3);
                    yield* ending === 'deleted' ? editsOf(memberDb).deleteAccount('mono-to') : unshare;
                    yield* exchange;
                    yield* expectPayer({ [PRIVATE]: amount / PRECISION }, 0);
                })
        );

        it.effect.each(households.flatMap(household => [false, true].map(hasUserName => ({ ...household, hasUserName }))))(
            'removes an own shared account on every own device: %j',
            household =>
                Effect.gen(function* () {
                    const { exchange, openFresh, balancesOf, expectDevice } = yield* start(household);
                    const phone = editsOf(testDb);
                    const balances = { [PRIVATE]: -3, [SHARED]: -4 };

                    yield* phone.openAccount('own-shared');
                    yield* phone.seed.directTransfer({
                        exchangeRate: 1,
                        operatedAt: OPERATED_AT,
                        sourceAccountId: yield* phone.accountId(),
                        sourceAmount: 2 * PRECISION,
                        sourceEntryExchangeRate: 1,
                        targetAccountId: yield* phone.accountId('own-shared'),
                        targetAmount: 2 * PRECISION,
                        toIban: null,
                        title: 'Savings'
                    });
                    yield* phone.refresh;
                    yield* exchange;
                    yield* shareAccount(testDb, yield* phone.accountId('own-shared'));
                    yield* exchange;
                    yield* phone.deleteAccount('own-shared');
                    yield* exchange;
                    yield* openFresh;
                    yield* Effect.forEach([testDb, tabletDb], database => expectDevice(database, balances, 0));
                    expect(yield* balancesOf(freshDb)).toEqual(balances);
                })
        );
    });
});
