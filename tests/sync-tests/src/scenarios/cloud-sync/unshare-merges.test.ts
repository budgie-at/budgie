import { TestSeedService } from '@budgie-at/test-kit';
import { HouseholdShareService, SyncApplyService } from '@budgie/cloud-sync';
import { HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, SyncZoneRoleEnum } from '@budgie/contracts';
import { describe, expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    onShareDevice,
    prepareDevice,
    pullZones,
    shareAccount,
    shareAndUpload,
    shareDevices,
    startHousehold,
    testDb,
    uploadDevice
} from '../../harness';
import { pullWithAutomation } from '../../harness/cloud/automation-harness';
import { FakeCloudTransport } from '../../harness/cloud/fake-cloud-transport';
import { AMOUNT, EDITED_AMOUNT, editsOf, entriesOf, readsOf } from '../../harness/cloud/merge-edits';
import { editRecord, openRecord } from '../../harness/cloud/merge-records';

import type { SyncIncomingRecordInterface } from '@budgie/cloud-sync';
import type { Db } from '@budgie/contracts';

type Edits = ReturnType<typeof editsOf>;
type Reads = ReturnType<typeof readsOf>;

const CUSTOM = `category_id = (SELECT id FROM categories WHERE title = 'Custom')`;

const bankPair = (phone: Edits) =>
    Effect.all([
        phone.bank('tx-expense', { mcc: '4829' }),
        phone.bank('tx-income', { mcc: '4829', seconds: 5 }),
        phone.run(`UPDATE accounts SET iban = 'UA-TO' WHERE external_id = 'mono-to'`),
        phone.run(`UPDATE transaction_entries SET to_iban = 'UA-TO' WHERE external_id = 'tx-expense'`)
    ]);

const refundPair = (phone: Edits) =>
    Effect.gen(function* () {
        yield* phone.seed.refundedExpense({
            accountId: yield* phone.accountId(),
            refundAccountId: yield* phone.accountId('mono-to'),
            expenseAmount: 5 * AMOUNT,
            refundAmounts: [AMOUNT],
            title: 'StoreX'
        });
        yield* phone.refresh;
    });

const AFTER_START = 180 * 86_400;

const removedIncome = (phone: Edits) =>
    Effect.gen(function* () {
        yield* phone.bank('transfer', { mcc: '4829', seconds: AFTER_START });
        yield* phone.convertExpense('transfer');
        yield* phone.bank('income-own', { mcc: '4829', seconds: AFTER_START });
        yield* phone.remove('income-own');
    });

const merges: Readonly<Record<string, (phone: Edits) => Effect.Effect<unknown, unknown, Db>>> = {
    empty: () => Effect.void,
    none: bankPair,
    'none refund': refundPair,
    automatic: phone => Effect.andThen(bankPair(phone), phone.consolidate),
    'hand-made': phone => Effect.andThen(bankPair(phone), phone.insertMerge('merge', 'tx-expense', 'tx-income')),
    refund: phone => Effect.andThen(refundPair(phone), phone.mergeRefund()),
    removed: removedIncome
};

const zoneOrders = [
    [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE],
    [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE]
] as const;
const deliveries = [{}, { chunkSize: 1 }, { chunkSize: 1, order: 'reverse' }, { chunkSize: 1, order: 'shuffled' }] as const;
const orders = zoneOrders.flatMap(zones => deliveries.map(delivery => ({ zones, delivery })));
const sharedSets = [['mono-from'], ['mono-to'], ['mono-from', 'mono-to']] as const;
const rows = ['automatic', 'hand-made', 'refund'].flatMap(merge =>
    sharedSets.flatMap(shared => zoneOrders.flatMap(zones => deliveries.map(delivery => ({ merge, shared, zones, delivery }))))
);

const sharedInOrder = zoneOrders.flatMap(zones =>
    deliveries
        .slice(0, 2)
        .flatMap(delivery => sharedSets.flatMap(shared => shared.map(accountName => ({ zones, delivery, shared, accountName }))))
);

const startShared = (
    merge: string,
    shared: readonly string[],
    [first, second]: (typeof zoneOrders)[number],
    delivery: (typeof deliveries)[number],
    role = SyncZoneRoleEnum.OWNER
) =>
    Effect.gen(function* () {
        const { deviceB, clouds } = yield* startHousehold(role);
        const phone = { ...editsOf(testDb), ...readsOf(testDb) };
        const tablet = readsOf(deviceB);
        const pull = (database: typeof testDb, deviceId: string) =>
            Effect.forEach([first, second], zone => pullZones(database, clouds[zone], deviceId, [zone], delivery));
        const exchange = Effect.forEach(
            [1, 2, 3],
            () => Effect.all([uploadDevice(testDb, clouds), pull(deviceB, 'tablet'), uploadDevice(deviceB, clouds), pull(testDb, 'phone')]),
            { discard: true }
        );

        yield* new TestSeedService(testDb).accountPair();
        yield* merges[merge](phone);
        yield* exchange;

        const accountIds = yield* Effect.forEach(shared, name => phone.accountId(name));

        yield* Effect.forEach(accountIds, id => shareAndUpload(testDb, clouds, id));
        yield* exchange;

        const memberClouds = { ...clouds, personal: new FakeCloudTransport() };
        const exchangeWithMember = Effect.forEach(
            [1, 2, 3],
            () =>
                Effect.all([
                    uploadDevice(testDb, clouds),
                    pullZones(deviceB, clouds.household, 'member', [HOUSEHOLD_SYNC_ZONE], delivery),
                    uploadDevice(deviceB, memberClouds),
                    pull(testDb, 'phone')
                ]),
            { discard: true }
        );

        const syncFromTablet = Effect.all([uploadDevice(deviceB, clouds), pull(testDb, 'phone'), exchange], { discard: true });
        const replaceOnTablet = (name: string) =>
            Effect.gen(function* () {
                yield* editsOf(deviceB).reissue(name, 'mono-new');
                yield* editsOf(deviceB).deleteAccount(name);
                yield* syncFromTablet;
            });

        return {
            deviceB,
            clouds,
            phone,
            tablet,
            exchange,
            exchangeWithMember,
            accountIds,
            replaceOnTablet,
            syncFromTablet,
            pullTablet: pull(deviceB, 'fresh')
        };
    });

const addMemberCard = (member: Edits) =>
    Effect.andThen(
        member.run(
            `INSERT INTO accounts (title, type, instrument_id, external_id, icon, is_active, sync_id, sync_zone, nature)
                SELECT 'Member card', type, instrument_id, 'mono-to', icon, is_active, 'member-card', '${PERSONAL_SYNC_ZONE}', nature
                FROM accounts WHERE external_id = 'mono-from'`
        ),
        member.bank('tx-income', { seconds: 5 })
    );

const expectSame = (phone: Reads, tablet: Reads) => Effect.flatMap(phone.state, expected => tablet.expectState(expected));

const unshareOnPhone = (accountId: number) =>
    onShareDevice(
        testDb,
        Effect.flatMap(HouseholdShareService, service => service.unshareAccount(accountId))
    );

const unshareOn = (database: typeof testDb, name: string) =>
    Effect.flatMap(editsOf(database).accountId(name), id =>
        onShareDevice(
            database,
            Effect.flatMap(HouseholdShareService, service => service.unshareAccount(id))
        )
    );

describe('cloud-sync/un-sharing accounts of a merge', () => {
    shareDevices('merges', it => {
        it.effect.each(rows)('keeps the merge on both devices of the owner: %j', ({ merge, shared, zones, delivery }) =>
            Effect.gen(function* () {
                const { phone, tablet, exchange, accountIds } = yield* startShared(merge, shared, zones, delivery);
                const before = yield* phone.state;

                expect(before.merges).toHaveLength(1);
                yield* Effect.forEach(accountIds, unshareOnPhone);
                yield* exchange;
                expect(yield* phone.state).toEqual({ ...before, pending: 0, outbox: [] });
                expect(yield* tablet.state).toEqual(yield* phone.state);
            })
        );

        it.effect.each(
            rows.filter(({ shared }) => shared.length === 1).flatMap(row => [false, true].map(isUnshared => ({ ...row, isUnshared })))
        )('follows a deletion of the account (un-shared before: $isUnshared) $merge $shared $zones $delivery', row =>
            Effect.gen(function* () {
                const { phone, tablet, exchange, accountIds } = yield* startShared(row.merge, row.shared, row.zones, row.delivery);

                yield* row.isUnshared ? Effect.forEach(accountIds, unshareOnPhone) : Effect.void;
                yield* phone.deleteAccount(row.shared[0]);
                yield* exchange;
                expect(yield* phone.state).toMatchObject({ merges: [], links: [], pending: 0, outbox: [] });
                expect(yield* tablet.state).toEqual(yield* phone.state);
            })
        );

        it.effect.each(zoneOrders.map(zones => ({ zones })))('keeps the money when the merge was not uploaded yet: $zones', ({ zones }) =>
            Effect.gen(function* () {
                const { deviceB, phone, tablet, exchange, accountIds } = yield* startShared('none', ['mono-from'], zones, {});

                yield* editsOf(deviceB).insertMerge('late', 'tx-expense', 'tx-income');
                yield* tablet.expectState({ merges: ['TRANSFER_PAIR'] });
                yield* Effect.forEach(accountIds, unshareOnPhone);
                yield* exchange;
                expect(yield* phone.state).toMatchObject({ balances: [-AMOUNT, AMOUNT], pending: 0, outbox: [], hollow: 0 });
                expect(yield* tablet.state).toEqual(yield* phone.state);
            })
        );

        it.effect.each(
            rows.filter(({ merge }) => merge !== 'hand-made').flatMap(row => ['phone', 'tablet'].map(undoneOn => ({ ...row, undoneOn })))
        )('keeps the money when a merge made before the first upload is undone: %j', ({ merge, shared, zones, delivery, undoneOn }) =>
            Effect.gen(function* () {
                const { deviceB, phone, tablet, exchange, pullTablet } = yield* startShared('empty', shared, zones, delivery);

                yield* merges[merge](phone);
                const merged = yield* phone.state;

                expect(merged.merges).toHaveLength(1);
                yield* exchange;
                expect(yield* tablet.state).toEqual({ ...merged, outbox: [] });
                yield* editsOf(undoneOn === 'phone' ? testDb : deviceB).undo;
                yield* exchange;
                const undone = { ...merged, merges: [], links: [], outbox: [] };

                expect(yield* phone.state).toEqual(undone);
                expect(yield* tablet.state).toEqual(undone);
                yield* prepareDevice(deviceB, SyncZoneRoleEnum.OWNER);
                yield* pullTablet;
                yield* tablet.expectState({
                    balances: merged.balances,
                    merges: [],
                    links: [],
                    outbox: [],
                    hollow: 0,
                    ...(shared.length === 1 && { pending: 0 })
                });
            })
        );

        it.effect.each(
            rows
                .filter(({ merge, shared }) => merge === 'refund' && shared.length === 2)
                .flatMap(row => [0, 1].flatMap(unshared => ['none', 'none refund'].map(pair => ({ ...row, pair, unshared }))))
        )(
            'keeps the money when a merge is undone after one of its accounts was un-shared: %j',
            ({ pair, shared, zones, delivery, unshared }) =>
                Effect.gen(function* () {
                    const { phone, tablet, exchange, accountIds } = yield* startShared(pair, shared, zones, delivery);

                    yield* pair === 'none' ? phone.consolidate : phone.mergeRefund();
                    const { balances, merges: made } = yield* phone.state;

                    expect(made).toHaveLength(1);
                    yield* exchange;
                    yield* unshareOnPhone(accountIds[unshared]);
                    yield* exchange;
                    expect(yield* tablet.state).toEqual({ ...(yield* phone.state), merges: made });
                    yield* phone.undo;
                    yield* exchange;
                    expect(yield* phone.state).toMatchObject({ balances, merges: [], pending: 0, outbox: [], hollow: 0 });
                    expect(yield* tablet.state).toEqual(yield* phone.state);
                })
        );

        it.effect.each(
            zoneOrders.flatMap(zones =>
                deliveries.flatMap(delivery => ['mono-from', 'mono-to'].map(shared => ({ zones, delivery, shared })))
            )
        )('keeps an edit of a source with accounts in both zones when the merge no longer lists it: %j', ({ zones, delivery, shared }) =>
            Effect.gen(function* () {
                const { deviceB, phone, tablet, exchange } = yield* startShared('none', [shared], zones, delivery);

                yield* phone.seed.category('Custom');
                yield* phone.topUp;
                yield* phone.absorb('tx-expense', 'top-up', 'MANUAL_EXPENSE_DUPLICATE');
                yield* exchange;
                expect(yield* tablet.state).toEqual(yield* phone.state);
                yield* phone.edit(`UPDATE transaction_entries SET ${CUSTOM} WHERE ${entriesOf('top-up')}`);
                yield* editsOf(deviceB).undo;
                yield* editsOf(deviceB).editAmount('top-up');
                yield* exchange;
                yield* phone.expectState({ merges: [], pending: 0, outbox: [], hollow: 0 });
                expect(yield* tablet.state).toEqual(yield* phone.state);
                yield* phone.expectAmounts('top-up', [EDITED_AMOUNT, EDITED_AMOUNT]);
                yield* tablet.expectAmounts('top-up', [EDITED_AMOUNT, EDITED_AMOUNT]);
                expect(yield* phone.categories('top-up')).toEqual(['Custom USER', 'Custom USER']);
            })
        );

        it.effect.each(deliveries)('uploads no empty record of a source that an older version moved without a marker: %j', delivery =>
            Effect.gen(function* () {
                const { deviceB, clouds, phone, tablet } = yield* startShared('automatic', [], zoneOrders[0], {});
                const { balances } = yield* phone.state;
                const isSource = (record: SyncIncomingRecordInterface) =>
                    ['tx-expense', 'tx-income'].some(name => openRecord(record).encryptedFields['externalId'] === name);
                const deliver = (zone: (typeof zoneOrders)[number][0], isUndone: boolean) =>
                    onShareDevice(
                        deviceB,
                        Effect.flatMap(SyncApplyService, service =>
                            Effect.forEach(clouds[zone].pull('tablet', delivery), ({ records, deletions }) =>
                                service.apply({
                                    records: records
                                        .filter(record => isUndone || !isSource(record))
                                        .map(record => (isSource(record) ? editRecord(record, { movedFrom: '' }) : record)),
                                    deletions
                                })
                            )
                        )
                    );

                yield* Effect.forEach(['mono-from', 'mono-to'], name =>
                    Effect.flatMap(phone.accountId(name), id => shareAndUpload(testDb, clouds, id))
                );
                yield* deliver(HOUSEHOLD_SYNC_ZONE, false);
                yield* deliver(PERSONAL_SYNC_ZONE, false);
                yield* phone.undo;
                yield* uploadDevice(testDb, clouds);
                yield* deliver(HOUSEHOLD_SYNC_ZONE, true);

                const { saves } = yield* uploadDevice(deviceB, clouds);

                expect(
                    saves.flatMap(({ records }) => records).filter(({ encryptedFields }) => encryptedFields['entries'] === '[]')
                ).toEqual([]);
                yield* tablet.expectState({ balances, merges: [], outbox: [] });
            })
        );

        it.effect.each(
            rows
                .filter(({ merge, shared }) => merge !== 'hand-made' && shared.length === 2)
                .flatMap(row => [0, 1].map(unshared => ({ ...row, unshared })))
        )('keeps the money on a device that syncs only after an un-share and an undo: %j', ({ merge, shared, zones, delivery, unshared }) =>
            Effect.gen(function* () {
                const { clouds, phone, tablet, exchange, accountIds } = yield* startShared(merge, shared, zones, delivery);
                const { balances } = yield* phone.state;

                yield* unshareOnPhone(accountIds[unshared]);
                yield* uploadDevice(testDb, clouds);
                yield* phone.undo;
                yield* uploadDevice(testDb, clouds);
                yield* exchange;
                yield* phone.expectState({ balances, merges: [], links: [], pending: 0, outbox: [], hollow: 0 });
                yield* expectSame(phone, tablet);
            })
        );

        it.effect.each(orders)(
            'keeps a shared expense with a private refund on a late device and on a new one: %j',
            ({ zones, delivery }) =>
                Effect.gen(function* () {
                    const { deviceB, clouds, phone, tablet, exchange, pullTablet } = yield* startShared(
                        'none refund',
                        ['mono-from'],
                        zones,
                        delivery
                    );

                    yield* phone.mergeRefund();
                    const merged = { ...(yield* phone.state), outbox: [] };

                    yield* uploadDevice(testDb, clouds);
                    yield* pullZones(deviceB, clouds[zones[0]], 'tablet', [zones[0]], delivery);
                    yield* uploadDevice(deviceB, clouds);
                    yield* exchange;
                    expect(yield* phone.state).toEqual(merged);
                    expect(yield* tablet.state).toEqual(merged);
                    yield* prepareDevice(deviceB, SyncZoneRoleEnum.OWNER);
                    yield* pullTablet;
                    expect(yield* tablet.state).toEqual(merged);
                })
        );

        it.effect.each([true, false])('keeps a shared expense when a member first syncs after its refund was linked (%s)', isLinkedFirst =>
            Effect.gen(function* () {
                const { deviceB, clouds, phone, tablet, exchangeWithMember } = yield* startShared(
                    'none refund',
                    ['mono-from'],
                    zoneOrders[0],
                    {}
                );

                yield* prepareDevice(deviceB, SyncZoneRoleEnum.PARTICIPANT);
                yield* isLinkedFirst ? Effect.void : exchangeWithMember;
                yield* phone.mergeRefund();
                const merged = { ...(yield* phone.state), outbox: [] };

                yield* uploadDevice(testDb, clouds);
                yield* exchangeWithMember;
                expect(yield* phone.state).toEqual(merged);
                yield* tablet.expectState({ balances: [-5 * AMOUNT], merges: [], pending: 0, outbox: [], hollow: 0 });
            })
        );

        it.effect.each(['un-shares', 'deletes'])('ends the merge of a member when the owner %s the account', action =>
            Effect.gen(function* () {
                const { deviceB, phone, tablet, accountIds, exchangeWithMember } = yield* startShared(
                    'none',
                    ['mono-from'],
                    zoneOrders[0],
                    { chunkSize: 1 }
                );
                const member = editsOf(deviceB);

                yield* prepareDevice(deviceB, SyncZoneRoleEnum.PARTICIPANT);
                yield* exchangeWithMember;
                yield* addMemberCard(member);
                yield* member.insertMerge('merge', 'tx-expense', 'tx-income');
                yield* exchangeWithMember;
                yield* tablet.expectState({ balances: [-AMOUNT, AMOUNT], merges: ['TRANSFER_PAIR'], pending: 0, hollow: 0 });
                yield* phone.expectState({ balances: [-AMOUNT, AMOUNT], pending: 0, hollow: 0 });
                yield* action === 'deletes' ? phone.deleteAccount('mono-from') : Effect.forEach(accountIds, unshareOnPhone);
                yield* exchangeWithMember;
                yield* tablet.expectState({ balances: [AMOUNT], merges: [], links: [], pending: 0, outbox: [], hollow: 0 });
            })
        );

        it.effect.each(
            zoneOrders.flatMap(zones =>
                deliveries.flatMap(delivery =>
                    ['mono-from', 'mono-to'].flatMap(shared => ['phone', 'tablet'].map(undoneOn => ({ zones, delivery, shared, undoneOn })))
                )
            )
        )(
            'keeps both halves of a transfer that was made before the share, merged in place and separated again: %j',
            ({ zones, delivery, shared, undoneOn }) =>
                Effect.gen(function* () {
                    const { deviceB, clouds, phone, tablet, exchange } = yield* startShared('none', [], zones, delivery);

                    yield* phone.topUp;
                    yield* exchange;
                    yield* shareAndUpload(testDb, clouds, yield* phone.accountId(shared));
                    yield* exchange;
                    yield* phone.absorb('tx-expense', 'top-up', 'MANUAL_EXPENSE_DUPLICATE');
                    yield* exchange;
                    yield* expectSame(phone, tablet);
                    yield* phone.editAmount('top-up');
                    yield* exchange;
                    yield* phone.expectState({ outbox: [] });
                    yield* editsOf(undoneOn === 'phone' ? testDb : deviceB).undo;
                    yield* exchange;
                    yield* phone.expectState({ merges: [], links: [], pending: 0, outbox: [], hollow: 0 });
                    yield* phone.expectAmounts('top-up', [EDITED_AMOUNT, EDITED_AMOUNT]);
                    yield* expectSame(phone, tablet);
                })
        );

        it.effect.each(zoneOrders.flatMap(zones => ['mono-from', 'mono-to'].map(first => ({ zones, first }))))(
            'shows a merge on a new device when its accounts were shared one after the other: %j',
            ({ zones, first }) =>
                Effect.gen(function* () {
                    const { deviceB, clouds, phone, tablet, exchange, pullTablet } = yield* startShared('automatic', [first], zones, {});
                    const merged = yield* phone.state;

                    yield* shareAndUpload(testDb, clouds, yield* phone.accountId(first === 'mono-from' ? 'mono-to' : 'mono-from'));
                    yield* exchange;
                    yield* prepareDevice(deviceB, SyncZoneRoleEnum.OWNER);
                    yield* pullTablet;
                    expect(yield* tablet.state).toEqual(merged);
                })
        );

        it.effect.each(deliveries.map(delivery => ({ delivery })))(
            'keeps the other half on a new device when a member took the shared half of a merge away: %j',
            ({ delivery }) =>
                Effect.gen(function* () {
                    const { deviceB, clouds, phone, tablet, exchange, pullTablet } = yield* startShared(
                        'none',
                        ['mono-from'],
                        zoneOrders[1],
                        delivery
                    );

                    yield* phone.consolidate;
                    yield* exchange;
                    yield* phone.expectState({ merges: ['TRANSFER_PAIR'] });
                    const [syncId] = yield* phone.column<string>(
                        `SELECT sync_id AS value FROM transactions WHERE external_id = 'tx-expense'`
                    );

                    clouds.household.remove('Transaction', HOUSEHOLD_SYNC_ZONE, syncId);
                    yield* exchange;
                    yield* phone.expectState({ balances: [AMOUNT], merges: [], outbox: [], hollow: 0 });
                    yield* expectSame(phone, tablet);
                    yield* prepareDevice(deviceB, SyncZoneRoleEnum.OWNER);
                    yield* pullTablet;
                    yield* tablet.expectState({ balances: [AMOUNT], merges: [], hollow: 0 });
                })
        );

        it.effect.each(orders.flatMap(order => ['phone', 'tablet'].map(importedOn => ({ ...order, importedOn }))))(
            '#2496 keeps another income after the account of the removed one was shared: %j',
            ({ zones, delivery, importedOn }) =>
                Effect.gen(function* () {
                    const { deviceB, phone, tablet, exchange } = yield* startShared('removed', ['mono-to'], zones, delivery);
                    const device = editsOf(importedOn === 'phone' ? testDb : deviceB);

                    yield* device.bank('income-other', { mcc: '4829', seconds: AFTER_START + 60 });
                    yield* device.consolidate;
                    yield* exchange;
                    yield* phone.consolidate;
                    yield* editsOf(deviceB).consolidate;
                    yield* exchange;
                    yield* phone.expectState({ balances: [-AMOUNT, 2 * AMOUNT], merges: [], pending: 0, outbox: [] });
                    yield* expectSame(phone, tablet);
                })
        );

        it.effect('#2496 still merges another income on a member who never got the removal of the own one', () =>
            Effect.gen(function* () {
                const { deviceB, phone, tablet, exchangeWithMember } = yield* startShared(
                    'removed',
                    ['mono-from', 'mono-to'],
                    zoneOrders[0],
                    {}
                );
                const member = editsOf(deviceB);

                yield* prepareDevice(deviceB, SyncZoneRoleEnum.PARTICIPANT);
                yield* exchangeWithMember;
                yield* member.bank('income-other', { mcc: '4829', seconds: AFTER_START + 60 });
                yield* member.consolidate;
                yield* exchangeWithMember;
                yield* tablet.expectState({ balances: [-AMOUNT, AMOUNT], merges: ['TRANSFER_PAIR'], pending: 0, outbox: [] });
                yield* phone.expectState({ balances: [-AMOUNT, AMOUNT], pending: 0, outbox: [], hollow: 0 });
            })
        );

        it.effect.each(orders)('leaves a refunded expense alone while its shared half waits: %j', ({ zones, delivery }) =>
            Effect.gen(function* () {
                const { deviceB, clouds, phone, tablet, exchange, pullTablet } = yield* startShared('refund', [], zones, delivery);

                yield* shareAndUpload(testDb, clouds, yield* phone.accountId('mono-from'));
                yield* phone.remove('rf-refund-0');
                yield* exchange;
                yield* phone.expectState({ balances: [-5 * AMOUNT], pending: 0, outbox: [], hollow: 0 });
                yield* expectSame(phone, tablet);
                yield* prepareDevice(deviceB, SyncZoneRoleEnum.OWNER);
                yield* pullTablet;
                yield* expectSame(phone, tablet);
            })
        );

        it.effect.each(['none', 'automatic', 'refund'])(
            'uploads an un-share made before the end of the share arrived, when the cloud checks for conflicts: %s',
            merge =>
                Effect.gen(function* () {
                    const { deviceB, clouds, phone, tablet, exchange } = yield* startShared(merge, [], zoneOrders[0], {});
                    const before = yield* phone.state;

                    clouds.personal.isStrict = true;
                    clouds.household.isStrict = true;
                    yield* shareAndUpload(testDb, clouds, yield* phone.accountId('mono-from'));
                    yield* pullZones(deviceB, clouds.household, 'tablet', [HOUSEHOLD_SYNC_ZONE]);
                    yield* unshareOn(deviceB, 'mono-from');
                    yield* pullZones(deviceB, clouds.personal, 'tablet', [PERSONAL_SYNC_ZONE]);
                    yield* exchange;
                    yield* phone.expectState(before);
                    yield* expectSame(phone, tablet);
                })
        );

        it.effect.each(orders)('brings a transfer back with its account when it saw only half of the share: %j', ({ zones, delivery }) =>
            Effect.gen(function* () {
                const { deviceB, clouds, phone, tablet, exchange } = yield* startShared('none', [], zones, delivery);

                yield* phone.topUp;
                yield* exchange;
                const before = yield* phone.state;

                yield* shareAndUpload(testDb, clouds, yield* phone.accountId('mono-to'));
                yield* pullZones(deviceB, clouds.household, 'tablet', [HOUSEHOLD_SYNC_ZONE], delivery);
                yield* unshareOn(testDb, 'mono-to');
                yield* exchange;
                yield* phone.expectState(before);
                yield* expectSame(phone, tablet);
            })
        );

        it.effect.each(orders)('leaves no empty transaction when a merge meets a share on another device: %j', ({ zones, delivery }) =>
            Effect.gen(function* () {
                const { deviceB, clouds, phone, tablet } = yield* startShared('none', [], zones, delivery);
                const { balances } = yield* phone.state;
                const sync = (database: typeof testDb, deviceId: string) =>
                    Effect.andThen(
                        Effect.forEach(zones, zone => pullWithAutomation(database, clouds[zone], deviceId, delivery)),
                        uploadDevice(database, clouds)
                    );

                yield* phone.consolidate;
                yield* shareAccount(deviceB, yield* editsOf(deviceB).accountId('mono-to'));
                yield* uploadDevice(testDb, clouds);
                yield* Effect.forEach([1, 2, 3], () => Effect.andThen(sync(deviceB, 'tablet'), sync(testDb, 'phone')));
                yield* phone.expectState({ balances, pending: 0, outbox: [], hollow: 0 });
                yield* expectSame(phone, tablet);
            })
        );

        it.effect.each(
            orders.flatMap(row =>
                [['mono-to'], ['mono-from', 'mono-to']].flatMap(shared => shared.map(replaced => ({ ...row, shared, replaced })))
            )
        )(
            'moves a transfer edited here when another device replaces and deletes its shared account: %j',
            ({ zones, delivery, shared, replaced }) =>
                Effect.gen(function* () {
                    const { clouds, phone, tablet, exchange, replaceOnTablet } = yield* startShared('empty', [], zones, delivery);

                    yield* phone.topUp;
                    yield* phone.openAccount('mono-new');
                    yield* exchange;
                    yield* Effect.forEach([...shared, 'mono-new'], name =>
                        Effect.flatMap(phone.accountId(name), id => shareAndUpload(testDb, clouds, id))
                    );
                    yield* exchange;
                    yield* phone.save('top-up', { amounts: [7, 7] }, 60);
                    yield* replaceOnTablet(replaced);
                    const amount = shared.length === 1 && 'order' in delivery ? AMOUNT : EDITED_AMOUNT;

                    yield* phone.expectState({
                        balances: [-amount, amount],
                        pending: 0,
                        outbox: [],
                        hollow: 0,
                        entriesOfDeleted: 0
                    });
                    yield* expectSame(phone, tablet);
                })
        );

        it.effect.each(deliveries.slice(0, 2))(
            'keeps a refund edited here when another device un-shares the account of its expense: %j',
            delivery =>
                Effect.gen(function* () {
                    const [zones] = zoneOrders;
                    const { deviceB, phone, tablet, syncFromTablet } = yield* startShared(
                        'refund',
                        ['mono-from', 'mono-to'],
                        zones,
                        delivery
                    );

                    yield* phone.editAmount('rf-refund-0');
                    yield* unshareOn(deviceB, 'mono-from');
                    yield* syncFromTablet;
                    yield* phone.expectState({
                        balances: [-5 * AMOUNT, EDITED_AMOUNT],
                        merges: ['REFUND'],
                        pending: 0,
                        outbox: [],
                        hollow: 0
                    });
                    yield* expectSame(phone, tablet);
                })
        );

        it.effect.each([
            ...zoneOrders.flatMap(zones =>
                ['automatic', 'refund'].flatMap(merge =>
                    sharedSets[2].map(accountName => ({
                        role: SyncZoneRoleEnum.OWNER,
                        zones,
                        delivery: deliveries[0],
                        merge,
                        shared: sharedSets[2],
                        accountName,
                        edited: 'all amounts'
                    }))
                )
            ),
            ...[SyncZoneRoleEnum.OWNER, SyncZoneRoleEnum.PARTICIPANT].flatMap(role =>
                sharedInOrder.map(row => ({ ...row, role, merge: 'automatic', edited: 'one part' }))
            )
        ])('keeps a merge split here when another device replaces and deletes its shared account: %j', row =>
            Effect.gen(function* () {
                const { role, zones, delivery, merge, shared, accountName, edited } = row;
                const { clouds, phone, tablet, exchange, replaceOnTablet } = yield* startShared(merge, shared, zones, delivery, role);
                const ofReplaced = `account_id = (SELECT id FROM accounts WHERE external_id = '${accountName}')
                    ${edited === 'one part' ? 'AND original_transaction_id IS NOT NULL' : ''}`;

                yield* phone.openAccount('mono-new');
                yield* shareAndUpload(testDb, clouds, yield* phone.accountId('mono-new'));
                yield* exchange;
                const { balances, merges: made } = yield* phone.state;

                yield* phone.run(
                    `INSERT INTO transaction_entries (sync_id, sync_zone, type, account_id, transaction_id, original_transaction_id, amount, exchange_rate)
                    SELECT 'half-' || id, sync_zone, type, account_id, transaction_id, original_transaction_id, amount / 2, exchange_rate
                    FROM transaction_entries WHERE ${ofReplaced}`
                );
                yield* phone.edit(`UPDATE transaction_entries SET amount = amount / 2 WHERE ${ofReplaced} AND sync_id NOT LIKE 'half-%'`);
                yield* replaceOnTablet(accountName);
                yield* phone.expectState({ balances, merges: made, outbox: [], hollow: 0, ...(shared.length === 2 && { pending: 0 }) });
                yield* tablet.expectState({ ...(yield* phone.state), pending: 0 });
            })
        );

        it.effect.each(sharedInOrder)(
            'keeps a merged transfer commented here when another device un-shares its account: %j',
            ({ zones, delivery, shared, accountName }) =>
                Effect.gen(function* () {
                    const { deviceB, phone, tablet, exchange, syncFromTablet } = yield* startShared('none', shared, zones, delivery);

                    yield* phone.topUp;
                    yield* phone.absorb('tx-expense', 'top-up', 'MANUAL_EXPENSE_DUPLICATE');
                    yield* exchange;
                    yield* phone.comment('top-up');
                    yield* unshareOn(deviceB, accountName);
                    yield* syncFromTablet;
                    yield* phone.expectState({ links: ['top-up > tx-expense'], pending: 0, outbox: [], hollow: 0 });
                    yield* expectSame(phone, tablet);
                })
        );

        it.effect.each(orders)(
            'keeps an expense edited here when the shared account of its refund is replaced: %j',
            ({ zones, delivery }) =>
                Effect.gen(function* () {
                    const { deviceB, clouds, phone, tablet, exchange, syncFromTablet } = yield* startShared(
                        'refund',
                        ['mono-to'],
                        zones,
                        delivery
                    );
                    const other = editsOf(deviceB);

                    yield* phone.openAccount('mono-new');
                    yield* shareAndUpload(testDb, clouds, yield* phone.accountId('mono-new'));
                    yield* exchange;
                    yield* phone.editAmount('rf-expense', 4 * AMOUNT);
                    yield* other.reissue('mono-to', 'mono-new');
                    yield* other.seed.category('Custom');
                    yield* other.edit(`UPDATE transaction_entries SET ${CUSTOM} WHERE ${entriesOf('rf-refund-0')}`);
                    yield* other.deleteAccount('mono-to');
                    yield* syncFromTablet;
                    yield* phone.expectState({ balances: [-4 * AMOUNT, AMOUNT], merges: ['REFUND'], pending: 0, outbox: [], hollow: 0 });
                    yield* expectSame(phone, tablet);
                })
        );

        it.effect.each(orders)(
            'keeps the money when one account of a transfer is un-shared and the other one replaced: %j',
            ({ zones, delivery }) =>
                Effect.gen(function* () {
                    const { deviceB, clouds, phone, tablet, exchange, replaceOnTablet } = yield* startShared(
                        'automatic',
                        ['mono-to'],
                        zones,
                        delivery
                    );

                    yield* phone.openAccount('mono-new');
                    yield* shareAndUpload(testDb, clouds, yield* phone.accountId('mono-new'));
                    yield* exchange;
                    yield* unshareOn(deviceB, 'mono-to');
                    yield* replaceOnTablet('mono-from');
                    yield* phone.expectState({ balances: [-AMOUNT, AMOUNT], outbox: [], hollow: 0 });
                    yield* expectSame(phone, tablet);
                })
        );

        it.effect.each(orders)(
            'removes an expense from a member when it was moved to a private account and deleted: %j',
            ({ zones, delivery }) =>
                Effect.gen(function* () {
                    const { phone, tablet, exchangeWithMember } = yield* startShared(
                        'none',
                        ['mono-from'],
                        zones,
                        delivery,
                        SyncZoneRoleEnum.PARTICIPANT
                    );

                    yield* exchangeWithMember;
                    yield* phone.seed.account({ externalId: 'mono-new' });
                    yield* phone.move('tx-expense', 'mono-new');
                    yield* phone.remove('tx-expense');
                    yield* exchangeWithMember;
                    yield* tablet.expectState({ balances: [AMOUNT], pending: 0, outbox: [] });
                })
        );

        it.effect.each(orders)(
            'leaves nothing waiting when the shared part of an unsent merge is deleted elsewhere: %j',
            ({ zones, delivery }) =>
                Effect.gen(function* () {
                    const { deviceB, phone, tablet, syncFromTablet } = yield* startShared('none', ['mono-to'], zones, delivery);

                    yield* phone.insertMerge('late', 'tx-expense', 'tx-income');
                    yield* editsOf(deviceB).remove('tx-income', 'hard');
                    yield* syncFromTablet;
                    yield* phone.expectState({ merges: [], pending: 0, outbox: [], hollow: 0 });
                    yield* expectSame(phone, tablet);
                })
        );

        it.effect('applies a deletion that meets an un-share on another device', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, phone, tablet, exchange } = yield* startShared(
                    'none',
                    ['mono-from', 'mono-to'],
                    zoneOrders[0],
                    {}
                );
                yield* phone.remove('tx-income');
                yield* unshareOn(deviceB, 'mono-to');
                yield* uploadDevice(deviceB, clouds);
                yield* exchange;
                yield* phone.expectState({ balances: [-AMOUNT], pending: 0, outbox: [] });
                yield* expectSame(phone, tablet);
            })
        );
    });
});
