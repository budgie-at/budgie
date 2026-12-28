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
import { openRecord } from '../../harness/cloud/merge-records';

import type { SyncApplyBatchInterface } from '@budgie/cloud-sync';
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
const endings = ['un-shared', 'deleted', 'pPTt', 'PpTt', 'TtPp', 'TpPt', 'PTpt'] as const;
const deletions = [true, false].flatMap(isDeletedFirst => [true, false].map(isFromBank => ({ isDeletedFirst, isFromBank })));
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
        const payerClouds = { personal: new FakeCloudTransport(), household, userName: 'Payer Person' };
        const otherClouds = { personal: new FakeCloudTransport(), household, userName: 'Other Person' };
        [household, payerClouds.personal, otherClouds.personal].forEach(cloud => {
            cloud.isStrict = true;
        });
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
        const pull = (database: DB, clouds: typeof payerClouds, name: string, pulledZones: readonly string[] = zones) =>
            Effect.gen(function* () {
                const results = yield* Effect.forEach(pulledZones, zone =>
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
        const exchangeBetween = (members: typeof devices) =>
            Effect.forEach(
                [1, 2, 3, 4],
                () =>
                    Effect.forEach(members, ({ name, database, clouds }) =>
                        Effect.andThen(uploadDevice(database, clouds), pull(database, clouds, name))
                    ),
                { discard: true }
            );
        const exchange = exchangeBetween(devices);
        const runSteps = (steps: string, pulledZones: readonly string[] = zones) =>
            Effect.forEach(
                steps,
                step => {
                    const [device] = devices.filter(({ name }) => name.startsWith(step.toLowerCase()));

                    return step === step.toLowerCase()
                        ? Effect.asVoid(uploadDevice(device.database, device.clouds))
                        : pull(device.database, device.clouds, device.name, pulledZones);
                },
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
            exchangePayer: exchangeBetween(devices.slice(0, 2)),
            sendOther: uploadDevice(memberDb, otherClouds),
            runSteps,
            takeForTablet: (takenZones: readonly string[], deviceId = 'tablet') => {
                const batches = takenZones.flatMap(zone =>
                    (zone === HOUSEHOLD_SYNC_ZONE ? household : payerClouds.personal).pull(`${deviceId}-${zone}`, delivery)
                );

                return { records: batches.flatMap(batch => batch.records), deletions: batches.flatMap(batch => batch.deletions) };
            },
            applyOnTablet: (batch: SyncApplyBatchInterface) =>
                onDevice(
                    tabletDb,
                    Effect.flatMap(SyncApplyService, service => service.apply(batch))
                ),
            sharedRecords: () => household.inventory(HOUSEHOLD_SYNC_ZONE),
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

        it.effect.each(briefRows)('restores a joined half that the other person deletes before seeing the join: %j', row =>
            Effect.gen(function* () {
                const { exchange, exchangePayer, expectFamily, unshare, share, sendOther, own, other } = yield* startWithTransfer(row);

                yield* unshare;
                yield* exchange;
                yield* share;
                yield* sendOther;
                yield* exchangePayer;
                yield* editsOf(memberDb).removeNamed('');
                yield* sendOther;
                yield* exchange;
                yield* expectFamily({ ...own, ...other }, other);
            })
        );

        it.effect.each(briefRows)('shares nothing again when one device hears of the un-share late: %j', row =>
            Effect.gen(function* () {
                const { exchange, expectFamily, unshare, sendOther, runSteps, sharedRecords, own, other } = yield* startWithTransfer(row);

                yield* unshare;
                yield* sendOther;

                const shared = sharedRecords();

                yield* runSteps('Pp');
                yield* runSteps('T', [PERSONAL_SYNC_ZONE]);
                yield* runSteps('t');
                expect(sharedRecords()).toEqual(shared);
                yield* exchange;
                yield* expectFamily(own, other);
            })
        );

        it.effect.each(briefRows)('keeps the other half when the payer deletes theirs before the account is shared again: %j', row =>
            Effect.gen(function* () {
                const { exchange, expectFamily, unshare, share, sendOther, runSteps, other } = yield* startWithTransfer(row);

                yield* unshare;
                yield* exchange;
                yield* editsOf(testDb).removeNamed('Pocket money');
                yield* share;
                yield* sendOther;
                yield* runSteps('Pp');
                yield* exchange;
                yield* expectFamily({ [PRIVATE]: -1, ...other }, other);
            })
        );

        it.effect.each(briefRows)('keeps a newer version of the other half waiting when the payer deletes theirs: %j', row =>
            Effect.gen(function* () {
                const { exchange, unshare, share } = yield* startWithTransfer(row);
                const isHalf = `sync_zone = '${HOUSEHOLD_SYNC_ZONE}' AND json_extract(payload, '$.encryptedFields.type') = 'TRANSFER'`;
                const waiting = queryRows(tabletDb, 'SELECT missing_sync_id AS missing FROM sync_pending');

                yield* unshare;
                yield* exchange;
                yield* share;
                yield* exchange;
                yield* tabletDb.$client.unsafe(
                    `INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, payload)
                        SELECT sync_zone, sync_id, record_type, 'accounts', 'later', payload FROM sync_record WHERE ${isHalf}`
                );
                expect(yield* waiting).toEqual([{ missing: 'later' }]);
                const [{ recordName }] = yield* queryRows<{ readonly recordName: string }>(
                    tabletDb,
                    `SELECT sync_id AS recordName FROM transactions WHERE ${LIVE_TRANSFER}`
                );

                yield* onDevice(
                    tabletDb,
                    Effect.flatMap(SyncApplyService, service =>
                        service.apply({ records: [], deletions: [{ recordType: 'Transaction', recordName, zone: PERSONAL_SYNC_ZONE }] })
                    )
                );
                expect(yield* waiting).toEqual([{ missing: 'later' }]);
            })
        );

        it.effect.each(briefRows)('keeps a version of the other half from a newer app when the payer edits theirs: %j', row =>
            Effect.gen(function* () {
                const { exchange, unshare, share, runSteps } = yield* startWithTransfer(row);

                yield* unshare;
                yield* exchange;
                yield* share;
                yield* exchange;
                yield* tabletDb.$client.unsafe(
                    `INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, payload)
                        SELECT sync_zone, sync_id, record_type, 'SchemaVersion', '${HOUSEHOLD_SYNC_ZONE}', json_set(payload, '$.schemaVersion', 99)
                        FROM sync_record WHERE sync_zone = '${HOUSEHOLD_SYNC_ZONE}' AND json_extract(payload, '$.encryptedFields.type') = 'TRANSFER'`
                );
                yield* testDb.$client.unsafe(`UPDATE transactions SET title = 'Renamed' WHERE ${LIVE_TRANSFER}`);
                yield* runSteps('p');
                yield* runSteps('T', [PERSONAL_SYNC_ZONE]);
                expect(yield* queryRows(tabletDb, 'SELECT missing_record_type AS missing FROM sync_pending')).toEqual([
                    { missing: 'SchemaVersion' }
                ]);
            })
        );

        it.effect.each(
            briefRows.flatMap(row =>
                (
                    [
                        'sent',
                        'not sent',
                        'after a comment on the tablet',
                        'during a comment on the tablet',
                        'known by its account only'
                    ] as const
                ).map(unshared => ({ ...row, unshared }))
            )
        )('joins the halves when the payer edits theirs before the account is shared again: %j', row =>
            Effect.gen(function* () {
                const { exchange, expectFamily, unshare, share, sendOther, runSteps, other } = yield* startWithTransfer(row);

                if (row.unshared.endsWith('a comment on the tablet')) {
                    yield* tabletDb.$client.unsafe(`UPDATE transactions SET comment = 'From the tablet' WHERE ${LIVE_TRANSFER}`);
                    yield* row.unshared.startsWith('after') ? runSteps('t') : Effect.void;
                }

                yield* unshare;

                if (row.unshared === 'known by its account only') {
                    const deleted = yield* queryRows<{ readonly recordType: string; readonly recordName: string }>(
                        testDb,
                        `SELECT 'Account' AS recordType, sync_id AS recordName FROM accounts WHERE title = ?
                            UNION ALL SELECT 'Transaction', sync_id FROM transactions WHERE title = 'Bakery visit'`,
                        [SHARED]
                    );

                    yield* sendOther;
                    yield* onDevice(
                        testDb,
                        Effect.flatMap(SyncApplyService, service =>
                            service.apply({ records: [], deletions: deleted.map(record => ({ ...record, zone: HOUSEHOLD_SYNC_ZONE })) })
                        )
                    );
                } else {
                    yield* row.unshared === 'sent' ? exchange : Effect.andThen(sendOther, runSteps('P'));
                }

                yield* testDb.$client.unsafe(
                    `UPDATE transaction_entries SET amount = ? WHERE transaction_id = (SELECT id FROM transactions WHERE ${LIVE_TRANSFER})`,
                    [3 * PRECISION]
                );
                yield* editsOf(testDb).refresh;
                yield* share;
                yield* sendOther;
                yield* runSteps(row.unshared.startsWith('during') ? 'PpT' : 'Pp');
                yield* exchange;
                yield* expectFamily({ [PRIVATE]: row.isIncoming ? 2 : -4, ...other }, other);
                expect(
                    yield* queryRows(
                        testDb,
                        `SELECT id FROM transactions WHERE ${LIVE_TRANSFER} AND from_account_id IS NOT NULL AND to_account_id IS NOT NULL`
                    )
                ).toHaveLength(1);
            })
        );

        it.effect.each(
            briefRows.flatMap(row =>
                [true, false].flatMap(isExpense => [true, false].map(isUnshareSent => ({ ...row, isExpense, isUnshareSent })))
            )
        )('never adds the other half to a transfer that the payer replaced meanwhile: %j', row =>
            Effect.gen(function* () {
                const { exchange, expectPayer, expectDevice, unshare, share, sendOther, runSteps, own, other } =
                    yield* startWithTransfer(row);
                const isHalfKept = row.isExpense || row.isUnshareSent;
                const left = isHalfKept ? other : { [SHARED]: -4 };
                const side = row.isIncoming ? 'from_account_id' : 'to_account_id';
                const movedToSavings = row.isIncoming ? -2 : 2;
                const savingsBalance = row.isExpense ? 0 : movedToSavings;
                const savings = yield* new TestSeedService(testDb).account({ title: 'Savings' });
                const id = `(SELECT id FROM transactions WHERE sync_zone = '${PERSONAL_SYNC_ZONE}' AND title = 'Pocket money')`;

                yield* row.isUnshareSent ? Effect.andThen(unshare, exchange) : Effect.void;

                if (row.isExpense) {
                    yield* testDb.$client.unsafe(
                        `DELETE FROM transaction_entries WHERE transaction_id = ${id} AND account_id = (SELECT id FROM accounts WHERE title = ?)`,
                        [SHARED]
                    );
                    yield* testDb.$client.unsafe(
                        `UPDATE transactions SET type = '${row.isIncoming ? 'INCOME' : 'EXPENSE'}', ${side} = NULL WHERE id = ${id}`
                    );
                } else if (row.isUnshareSent) {
                    yield* testDb.$client.unsafe(
                        `INSERT INTO transaction_entries (sync_id, sync_zone, type, account_id, transaction_id, amount, exchange_rate)
                            VALUES ('savings-half', '${PERSONAL_SYNC_ZONE}', '${row.isIncoming ? 'CREDIT' : 'DEBIT'}', ?, ${id}, ?, 1)`,
                        [savings.id, 2 * PRECISION]
                    );
                    yield* testDb.$client.unsafe(`UPDATE transactions SET ${side} = ? WHERE id = ${id}`, [savings.id]);
                } else {
                    yield* testDb.$client.unsafe(
                        `UPDATE transaction_entries SET account_id = ? WHERE transaction_id = ${id}
                            AND account_id = (SELECT id FROM accounts WHERE title = ?)`,
                        [savings.id, SHARED]
                    );
                    yield* testDb.$client.unsafe(`UPDATE transactions SET ${side} = ? WHERE id = ${id}`, [savings.id]);
                }

                yield* editsOf(testDb).refresh;
                yield* row.isUnshareSent ? Effect.void : Effect.andThen(unshare, Effect.andThen(sendOther, runSteps('P')));
                yield* share;
                yield* sendOther;
                yield* runSteps('Pp');
                yield* exchange;
                yield* expectPayer({ ...own, ...left, Savings: savingsBalance }, Number(!row.isExpense) + Number(isHalfKept));
                yield* expectDevice(memberDb, left, Number(isHalfKept));
            })
        );

        it.effect.each(
            briefRows.flatMap(row =>
                (['kept private', 'shared', 'shared and edited', 'shared later'] as const).map(replacement => ({ ...row, replacement }))
            )
        )('keeps a replaced transfer that arrives with the returning other half: %j', row =>
            Effect.gen(function* () {
                const { exchange, expectPayer, unshare, share, sendOther, runSteps, takeForTablet, applyOnTablet, own, other } =
                    yield* startWithTransfer(row);
                const type = row.isIncoming ? 'INCOME' : 'EXPENSE';

                yield* unshare;
                yield* exchange;

                if (row.replacement === 'shared later') {
                    yield* share;
                    yield* sendOther;
                    yield* applyOnTablet(takeForTablet([HOUSEHOLD_SYNC_ZONE]));
                }

                yield* testDb.$client.unsafe(`UPDATE transactions SET type = '${type}' WHERE title = 'Pocket money'`);

                if (row.replacement !== 'kept private') {
                    yield* shareAccount(testDb, yield* editsOf(testDb).accountId('mono-from'));
                }

                yield* runSteps('p');

                if (row.replacement === 'shared and edited') {
                    yield* testDb.$client.unsafe(`UPDATE transactions SET comment = 'Edited' WHERE title = 'Pocket money'`);
                    yield* runSteps('p');
                }

                if (row.replacement !== 'shared later') {
                    yield* share;
                    yield* sendOther;
                }

                yield* applyOnTablet(
                    takeForTablet(row.replacement === 'kept private' ? householdFirst.toReversed() : [HOUSEHOLD_SYNC_ZONE])
                );
                expect(
                    yield* queryRows(tabletDb, `SELECT type FROM transactions WHERE title IN ('Pocket money', '') ORDER BY type`)
                ).toEqual([{ type }, { type: 'TRANSFER' }]);
                yield* exchange;
                yield* expectPayer({ ...own, ...other });
            })
        );

        it.effect.each(briefRows)('keeps an amount changed after a restore while the other half comes back first: %j', row =>
            Effect.gen(function* () {
                const { exchange, expectFamily, unshare, share, sendOther, takeForTablet, applyOnTablet, other } =
                    yield* startWithTransfer(row);

                yield* unshare;
                yield* exchange;
                yield* share;
                yield* sendOther;
                yield* tabletDb.$client.unsafe('UPDATE sync_record SET payload = NULL');
                yield* tabletDb.$client.unsafe(
                    `UPDATE transaction_entries SET amount = ? WHERE transaction_id = (SELECT id FROM transactions WHERE ${LIVE_TRANSFER})`,
                    [3 * PRECISION]
                );
                yield* editsOf(tabletDb).refresh;

                for (const zone of householdFirst) {
                    yield* applyOnTablet(takeForTablet([zone], 'restored'));
                }

                yield* exchange;
                yield* expectFamily({ [PRIVATE]: row.isIncoming ? 2 : -4, ...other }, other);
            })
        );

        it.effect.each(briefRows)('keeps the returned half when the payer shared theirs and deleted it meanwhile: %j', row =>
            Effect.gen(function* () {
                const { exchange, expectPayer, unshare, share, sendOther, runSteps, takeForTablet, applyOnTablet, other } =
                    yield* startWithTransfer(row);
                const type = row.isIncoming ? 'INCOME' : 'EXPENSE';

                yield* unshare;
                yield* exchange;
                yield* testDb.$client.unsafe(`UPDATE transactions SET type = '${type}' WHERE title = 'Pocket money'`);
                yield* shareAccount(testDb, yield* editsOf(testDb).accountId('mono-from'));
                yield* runSteps('p');
                yield* editsOf(testDb).removeNamed('Pocket money');
                yield* runSteps('p');
                yield* share;
                yield* sendOther;
                yield* applyOnTablet(takeForTablet([HOUSEHOLD_SYNC_ZONE]));
                yield* applyOnTablet(takeForTablet([PERSONAL_SYNC_ZONE]));
                yield* exchange;
                yield* expectPayer({ [PRIVATE]: -1, ...other });
            })
        );

        it.effect.each(briefRows)('keeps a replaced transfer waiting for its new account when the other half returns: %j', row =>
            Effect.gen(function* () {
                const { exchange, expectPayer, unshare, share, sendOther, runSteps, takeForTablet, applyOnTablet, own, other } =
                    yield* startWithTransfer(row);
                const id = `(SELECT id FROM transactions WHERE title = 'Pocket money')`;

                yield* unshare;
                yield* exchange;
                const savings = yield* new TestSeedService(testDb).account({ title: 'Savings' });

                yield* testDb.$client.unsafe(
                    `INSERT INTO transaction_entries (sync_id, sync_zone, type, account_id, transaction_id, amount, exchange_rate)
                        VALUES ('savings-half', '${PERSONAL_SYNC_ZONE}', '${row.isIncoming ? 'CREDIT' : 'DEBIT'}', ?, ${id}, ?, 1)`,
                    [savings.id, 2 * PRECISION]
                );
                yield* testDb.$client.unsafe(`UPDATE transactions SET ${row.isIncoming ? 'from' : 'to'}_account_id = ? WHERE id = ${id}`, [
                    savings.id
                ]);
                yield* editsOf(testDb).refresh;
                yield* runSteps('p');

                const { records, deletions } = takeForTablet([PERSONAL_SYNC_ZONE]);
                const isAccount = (incoming: (typeof records)[number]) => openRecord(incoming).recordType === 'Account';

                yield* applyOnTablet({ records: records.filter(incoming => !isAccount(incoming)), deletions });
                yield* share;
                yield* sendOther;
                yield* applyOnTablet(takeForTablet([HOUSEHOLD_SYNC_ZONE]));
                yield* applyOnTablet({ records: records.filter(isAccount), deletions: [] });
                yield* exchange;
                yield* expectPayer({ ...own, ...other, Savings: row.isIncoming ? -2 : 2 }, 2);
            })
        );

        it.effect.each(briefRows)('counts the transfer once when an old app version of the other person recreates its entry: %j', row =>
            Effect.gen(function* () {
                const { exchange, expectFamily, unshare, share, own, other } = yield* startWithTransfer(row);

                yield* unshare;
                yield* exchange;
                yield* share;
                yield* exchange;
                yield* memberDb.$client.unsafe(
                    `UPDATE transaction_entries SET sync_id = 'recreated' WHERE transaction_id = (SELECT id FROM transactions WHERE ${LIVE_TRANSFER})`
                );
                yield* memberDb.$client.unsafe(`UPDATE transactions SET comment = 'Edited' WHERE ${LIVE_TRANSFER}`);
                yield* exchange;
                yield* expectFamily({ ...own, ...other }, other);
            })
        );

        it.effect.each(briefRows.flatMap(row => [true, false].map(isArchived => ({ ...row, isArchived }))))(
            'keeps the other half when a tablet joins it before it sees that the payer replaced or archived it: %j',
            row =>
                Effect.gen(function* () {
                    const { exchange, expectPayer, expectDevice, unshare, share, sendOther, runSteps, own, other } =
                        yield* startWithTransfer(row);

                    yield* unshare;
                    yield* exchange;

                    if (row.isArchived) {
                        yield* testDb.$client.unsafe(`UPDATE transactions SET external_id = 'bank-row' WHERE title = 'Pocket money'`);
                        yield* editsOf(testDb).removeNamed('bank-row');
                    } else {
                        yield* testDb.$client.unsafe(
                            `UPDATE transactions SET type = '${row.isIncoming ? 'INCOME' : 'EXPENSE'}' WHERE title = 'Pocket money'`
                        );
                    }

                    yield* editsOf(testDb).refresh;
                    yield* runSteps('p');
                    yield* share;
                    yield* sendOther;
                    yield* runSteps('T', [HOUSEHOLD_SYNC_ZONE]);
                    yield* runSteps('T', [PERSONAL_SYNC_ZONE]);
                    yield* tabletDb.$client.unsafe(
                        `UPDATE transactions SET comment = 'Later' WHERE title = 'Pocket money' AND deleted_at IS NULL`
                    );
                    yield* exchange;
                    yield* expectPayer({ ...(row.isArchived ? { [PRIVATE]: -1 } : own), ...other });
                    yield* expectDevice(memberDb, other, 1);
                })
        );

        it.effect.each(briefRows)('keeps the half of a transfer merged with a bank row of the other account: %j', row =>
            Effect.gen(function* () {
                const { exchange, expectPayer, unshare, own } = yield* startWithTransfer(row);
                const phone = editsOf(testDb);
                const bank = row.isIncoming ? 'bankPairExpense' : 'bankPairIncome';

                const [{ id: mccCategoryId }] = yield* queryRows<{ readonly id: number }>(
                    memberDb,
                    `SELECT id FROM mcc_categories WHERE mcc = '4829'`
                );

                yield* editsOf(memberDb).seed[bank](
                    { externalId: 'other-bank', operatedAt: OPERATED_AT },
                    { accountId: yield* editsOf(memberDb).accountId('mono-to'), amount: 2 * PRECISION, mccCategoryId }
                );
                yield* editsOf(memberDb).refresh;
                yield* exchange;
                yield* phone.merge;
                yield* phone.refresh;
                expect((yield* readsOf(testDb).state).merges).toHaveLength(1);
                yield* exchange;
                yield* unshare;
                yield* exchange;
                yield* expectPayer(own);
            })
        );

        it.effect.each(briefRows.flatMap(row => deletions.map(deletion => ({ ...row, ...deletion }))))(
            'keeps a transfer deleted when the payer deletes it while the account is un-shared: %j',
            ({ isDeletedFirst, isFromBank, ...row }) =>
                Effect.gen(function* () {
                    const { exchange, expectDevice, expectPayer, unshare, sendOther, runSteps, other } = yield* startWithTransfer(row);

                    yield* isFromBank
                        ? testDb.$client.unsafe(`UPDATE transactions SET external_id = 'bank-transfer' WHERE ${LIVE_TRANSFER}`)
                        : Effect.void;
                    yield* exchange;
                    yield* editsOf(testDb).removeNamed(isFromBank ? 'bank-transfer' : 'Pocket money');
                    yield* unshare;
                    yield* isDeletedFirst ? Effect.andThen(runSteps('p'), sendOther) : Effect.andThen(sendOther, runSteps('Pp'));
                    yield* exchange;
                    yield* expectPayer({ [PRIVATE]: -1 }, 0);
                    yield* expectDevice(memberDb, other, 1);
                })
        );

        it.effect.each(briefRows)('keeps an edit that another own device made before it saw the un-share: %j', row =>
            Effect.gen(function* () {
                const { exchange, expectPayer, unshare, sendOther, runSteps, own } = yield* startWithTransfer(row);

                yield* tabletDb.$client.unsafe(`UPDATE transactions SET comment = 'From the tablet' WHERE ${LIVE_TRANSFER}`);
                yield* unshare;
                yield* sendOther;
                yield* runSteps('Ptp');
                yield* exchange;
                yield* expectPayer(own);
                yield* Effect.forEach([testDb, tabletDb, freshDb], database =>
                    Effect.map(queryRows(database, `SELECT comment FROM transactions WHERE ${LIVE_TRANSFER}`), found => {
                        expect(found).toEqual([{ comment: 'From the tablet' }]);
                    })
                );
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
                    const { exchange, expectPayer, unshare, sendOther, runSteps } = yield* start(household);
                    const phone = editsOf(testDb);
                    const mergeWith = (expense: string, other: string) =>
                        phone.insertMerge(`merge-${expense}`, expense, other).pipe(Effect.andThen(phone.refresh));

                    yield* transfer(testDb, false);
                    yield* phone.bank('tx-expense-3', { seconds: 4, amount: 2 * PRECISION, mcc: '4829' });
                    yield* Effect.forEach(['tx-expense-1', 'tx-expense-2'], (name, index) =>
                        phone.bank(name, { seconds: index, amount: PRECISION })
                    );
                    yield* Effect.forEach(['tx-income-1', 'tx-income-2'], (name, index) =>
                        editsOf(memberDb).bank(name, { seconds: index, amount: PRECISION })
                    );
                    yield* exchange;
                    yield* phone.consolidate;
                    yield* mergeWith('tx-expense-1', 'tx-income-1');
                    yield* mergeWith('tx-expense-2', 'tx-income-2');
                    yield* ending === 'un-shared' || ending === 'deleted' ? exchange : Effect.void;
                    const [{ amount }] = yield* queryRows<{ readonly amount: number }>(
                        testDb,
                        `SELECT b.amount FROM account_balances b INNER JOIN accounts a ON a.id = b.account_id WHERE a.title = ?`,
                        [PRIVATE]
                    );

                    expect((yield* readsOf(testDb).state).merges).toHaveLength(3);
                    yield* ending === 'deleted' ? editsOf(memberDb).deleteAccount('mono-to') : unshare;
                    yield* sendOther;
                    yield* ending === 'un-shared' || ending === 'deleted' ? Effect.void : runSteps(ending);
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
