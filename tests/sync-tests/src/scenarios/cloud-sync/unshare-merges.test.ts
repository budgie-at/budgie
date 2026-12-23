import { TestSeedService } from '@budgie-at/test-kit';
import { HouseholdShareService, SyncApplyService } from '@budgie/cloud-sync';
import { HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, SyncZoneRoleEnum } from '@budgie/contracts';
import { describe, expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    onShareDevice,
    prepareHousehold,
    pullZones,
    shareAndUpload,
    shareDevices,
    startHousehold,
    testDb,
    uploadDevice
} from '../../harness';
import { AMOUNT, EDITED_AMOUNT, editsOf, entriesOf, readsOf } from '../../harness/cloud/merge-edits';
import { editRecord, openRecord } from '../../harness/cloud/merge-records';

import type { SyncIncomingRecordInterface } from '@budgie/cloud-sync';
import type { Db } from '@budgie/contracts';

type Edits = ReturnType<typeof editsOf>;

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
    });

const merges: Readonly<Record<string, (phone: Edits) => Effect.Effect<unknown, unknown, Db>>> = {
    empty: () => Effect.void,
    none: bankPair,
    'none refund': refundPair,
    automatic: phone => Effect.andThen(bankPair(phone), phone.consolidate),
    'hand-made': phone => Effect.andThen(bankPair(phone), phone.insertMerge('merge', 'tx-expense', 'tx-income')),
    refund: phone => Effect.andThen(refundPair(phone), phone.mergeRefund())
};

const zoneOrders = [
    [HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE],
    [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE]
] as const;
const deliveries = [{}, { chunkSize: 1 }, { chunkSize: 1, order: 'reverse' }, { chunkSize: 1, order: 'shuffled' }] as const;
const sharedSets = [['mono-from'], ['mono-to'], ['mono-from', 'mono-to']] as const;
const rows = ['automatic', 'hand-made', 'refund'].flatMap(merge =>
    sharedSets.flatMap(shared => zoneOrders.flatMap(zones => deliveries.map(delivery => ({ merge, shared, zones, delivery }))))
);

const startShared = (
    merge: string,
    shared: readonly string[],
    [first, second]: (typeof zoneOrders)[number],
    delivery: (typeof deliveries)[number]
) =>
    Effect.gen(function* () {
        const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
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

        return { deviceB, clouds, phone, tablet, exchange, accountIds, pullTablet: pull(deviceB, 'fresh') };
    });

const unshareOnPhone = (accountId: number) =>
    onShareDevice(
        testDb,
        Effect.flatMap(HouseholdShareService, service => service.unshareAccount(accountId))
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
                yield* prepareHousehold(deviceB, SyncZoneRoleEnum.OWNER);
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
                yield* phone.seed.directTransfer({
                    exchangeRate: 1,
                    operatedAt: new Date('2026-10-01T10:00:00Z'),
                    sourceAccountId: yield* phone.accountId(),
                    sourceAmount: AMOUNT,
                    sourceEntryExchangeRate: 1,
                    targetAccountId: yield* phone.accountId('mono-to'),
                    targetAmount: AMOUNT,
                    toIban: null,
                    title: 'Top up'
                });
                yield* phone.run(`UPDATE transactions SET external_id = 'top-up' WHERE title = 'Top up'`);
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

                expect(saves.flatMap(({ records }) => records)).toEqual([]);
                yield* tablet.expectState({ balances, merges: [], outbox: [] });
            })
        );
    });
});
