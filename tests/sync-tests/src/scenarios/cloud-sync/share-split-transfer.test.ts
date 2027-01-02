import { appAtomRegistry } from '@app/@generic/constant/app-atom-registry.constant';
import { cloudSyncStatusAtom } from '@app/cloud-sync/constant/cloud-sync-status-atom.constant';
import { resetTestDb } from '@budgie-at/test-kit';
import {
    CloudSyncStatusEnum,
    ICloudParticipantRole,
    ICloudSyncScope,
    SYNC_RECORD_SCHEMA_VERSION,
    SyncApplyService
} from '@budgie/cloud-sync';
import { HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, PRECISION, Db, SyncRecordTypeEnum, SyncZoneRoleEnum } from '@budgie/contracts';
import { TransactionService } from '@budgie/ledger';
import { describe, expect } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';

import {
    testDb,
    makeSyncServiceContext,
    matchZoneLineage,
    participantsFor,
    syncService,
    reconfigureAndAcknowledgeMeta,
    flattenBatches,
    sentEvent,
    fetchedEvent,
    savedFrom,
    refreshAllBalances,
    uploadDevice,
    countRows,
    pullZones,
    queryRows,
    shareDevices,
    expectLedgers,
    expectTitleZones,
    expectNoRejections,
    pullHousehold,
    shareAndUpload,
    startHousehold,
    FakeCloudTransport,
    onDevice
} from '../../harness';
import { AMOUNT, EDITED_AMOUNT, editsOf, readsOf } from '../../harness/cloud/merge-edits';
import { editFirstEntry, openRecord } from '../../harness/cloud/merge-records';
import { pullAll, syncBoth } from '../../harness/cloud/share-harness';
import { startHouseholdWithMember } from '../../harness/cloud/share-tests-shared';

import type { SyncIncomingRecordInterface } from '@budgie/cloud-sync';

const OPERATED_AT = new Date('2026-10-06T10:00:00Z');
const SHARED_AMOUNT = 7_654_321;
const PRIVATE_AMOUNT = 3_141_592;
const PRIVATE_STRINGS = ['Savings', 'secret-plan', 'private memo', 'UA-PRIVATE-IBAN', `${PRIVATE_AMOUNT}`, 'Top up savings'];

const startSharedTransfer = Effect.fnUntraced(function* (memberRole: SyncZoneRoleEnum) {
    const { deviceB, clouds } = yield* startHousehold(memberRole);
    const { seed } = editsOf(testDb);
    const joint = yield* seed.account({ title: 'Joint' });
    const savings = yield* seed.account({ title: 'Savings' });
    const secretTag = yield* seed.tag('secret-plan');
    const transfer = yield* seed.directTransfer({
        exchangeRate: 1,
        operatedAt: OPERATED_AT,
        sourceAccountId: joint.id,
        sourceAmount: SHARED_AMOUNT,
        sourceEntryExchangeRate: 1,
        targetAccountId: savings.id,
        targetAmount: PRIVATE_AMOUNT,
        toIban: 'UA-PRIVATE-IBAN',
        title: 'Top up savings'
    });

    yield* testDb.$client.unsafe(`UPDATE transactions SET comment = 'private memo' WHERE id = ?`, [transfer.id]);
    yield* seed.transactionTag(transfer.id, secretTag.id);
    yield* seed.manualExpense({ accountId: savings.id, amount: 400_000, operatedAt: OPERATED_AT, title: 'Savings fee' });
    yield* refreshAllBalances(testDb);
    yield* uploadDevice(testDb, clouds);
    yield* shareAndUpload(testDb, clouds, joint.id);

    return { deviceB, clouds };
});

const phoneReads = readsOf(testDb);
const legIds = phoneReads.column<string>("SELECT sync_id AS value FROM sync_record WHERE record_type = 'TransactionLeg'");

const startOwnerLegDeletion = Effect.gen(function* () {
    const { deviceB, clouds } = yield* startSharedTransfer(SyncZoneRoleEnum.PARTICIPANT);
    const [legId] = yield* legIds;

    clouds.household.remove('TransactionLeg', HOUSEHOLD_SYNC_ZONE, legId);
    yield* testDb.$client.unsafe('UPDATE sync_zone_registry SET role = ?, database_scope = ? WHERE zone_label = ?', [
        SyncZoneRoleEnum.PARTICIPANT,
        ICloudSyncScope.SHARED,
        HOUSEHOLD_SYNC_ZONE
    ]);

    const deletion = {
        ...fetchedEvent(),
        scope: ICloudSyncScope.SHARED,
        deletions: [{ zoneName: 'household-zone', ownerName: '__defaultOwner__', recordType: 'TransactionLeg', recordName: legId }]
    };
    const start = Effect.fnUntraced(function* (context: ReturnType<typeof makeSyncServiceContext>) {
        const service = yield* syncService;
        yield* matchZoneLineage(context);
        yield* service.reconfigure;
        yield* uploadDevice(testDb, clouds);

        return service;
    });

    return { deviceB, clouds, legId, deletion, start };
});

const startTransferMove = Effect.gen(function* () {
    const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
    const phone = editsOf(testDb);

    yield* phone.seed.accountPair();
    yield* phone.openAccount('destination');
    yield* phone.topUp;

    return { deviceB, clouds, phone, tablet: { ...editsOf(deviceB), ...readsOf(deviceB) } };
});

describe('cloud-sync/share-split-transfer', () => {
    shareDevices('two devices', it => {
        it.effect.each([HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE])('takes the server amount when a conflicting debit moves to %s', zone =>
            Effect.gen(function* () {
                const { deviceB, clouds, phone, tablet } = yield* startTransferMove;
                const destination = yield* phone.accountId('destination');

                if (zone === PERSONAL_SYNC_ZONE) {
                    yield* uploadDevice(testDb, clouds);
                    yield* shareAndUpload(testDb, clouds, yield* phone.accountId('mono-to'));
                }

                yield* syncBoth(deviceB, clouds);
                yield* tablet.editAmount('top-up');
                yield* phone.reissue('mono-to', 'destination');
                yield* phone.editAmount('top-up', PRIVATE_AMOUNT);

                if (zone === PERSONAL_SYNC_ZONE) {
                    yield* phone.run("UPDATE transaction_entries SET sync_id = 'recreated', sync_zone = ? WHERE type = 'DEBIT'", zone);
                    yield* uploadDevice(testDb, clouds);
                    expectNoRejections(yield* pullZones(deviceB, clouds.personal, 'tablet', [PERSONAL_SYNC_ZONE]));
                } else {
                    yield* shareAndUpload(testDb, clouds, destination);
                    expectNoRejections((yield* pullAll(deviceB, clouds, 'tablet')).flat());
                }

                const legs = yield* queryRows(
                    deviceB,
                    `SELECT a.external_id AS account, e.sync_zone AS zone, e.amount
                        FROM transaction_entries e JOIN accounts a ON a.id = e.account_id ORDER BY e.type`
                );
                expect(legs).toEqual([
                    { account: 'mono-from', zone: PERSONAL_SYNC_ZONE, amount: PRIVATE_AMOUNT },
                    { account: 'destination', zone, amount: PRIVATE_AMOUNT }
                ]);
                yield* expectLedgers(testDb, deviceB);
            })
        );

        it.effect('keeps the offline amount when a household leg is recreated within its existing zone', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, phone, tablet } = yield* startTransferMove;
                const destination = yield* phone.accountId('destination');

                yield* uploadDevice(testDb, clouds);
                yield* shareAndUpload(testDb, clouds, yield* phone.accountId('mono-to'));
                yield* shareAndUpload(testDb, clouds, destination);
                yield* syncBoth(deviceB, clouds);
                yield* tablet.reissue('mono-to', 'destination');
                yield* tablet.editAmount('top-up');
                yield* phone.reissue('mono-to', 'destination');
                yield* phone.run("UPDATE transaction_entries SET sync_id = 'recreated' WHERE account_id = ?", destination);
                yield* uploadDevice(testDb, clouds);
                expectNoRejections(yield* pullHousehold(deviceB, clouds, 'tablet'));

                yield* tablet.expectCount("sync_record WHERE record_type = 'TransactionLeg' AND payload LIKE '%recreated%'", 1);
                yield* tablet.expectAmounts('top-up', [EDITED_AMOUNT, EDITED_AMOUNT]);
                yield* expectLedgers(testDb, deviceB);
            })
        );

        it.effect('merges a member’s offline amount and category when the owner moves a payment between shared accounts', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
                const phone = editsOf(testDb);
                const member = editsOf(deviceB);
                const { fromAccount, toAccount } = yield* phone.seed.accountPair();
                yield* phone.bank('tx-expense');
                yield* uploadDevice(testDb, clouds);
                yield* shareAndUpload(testDb, clouds, fromAccount.id);
                yield* shareAndUpload(testDb, clouds, toAccount.id);
                expectNoRejections(yield* pullHousehold(deviceB, clouds, 'member'));

                const { id } = yield* member.seed.category('Offline lunch');
                yield* member.run('UPDATE categories SET sync_zone = ? WHERE id = ?', HOUSEHOLD_SYNC_ZONE, id);
                yield* member.save('tx-expense', { amounts: [7], category: 'Offline lunch' }, 60);
                yield* phone.move('tx-expense', 'mono-to');
                yield* uploadDevice(testDb, clouds);
                expectNoRejections(yield* pullHousehold(deviceB, clouds, 'member'));

                const rows = yield* queryRows(deviceB, 'SELECT account_id, amount, category_id, category_source FROM transaction_entries');
                expect(rows).toEqual([
                    { account_id: yield* member.accountId('mono-to'), amount: EDITED_AMOUNT, category_id: id, category_source: 'USER' }
                ]);
                yield* expectLedgers(testDb, deviceB);
            })
        );

        it.effect.each([
            { isOwn: true, isDeleted: false, instrumentId: 1 },
            { isOwn: true, isDeleted: true, instrumentId: 1 },
            { isOwn: false, isDeleted: false, instrumentId: 1 },
            { isOwn: false, isDeleted: true, instrumentId: 1 },
            { isOwn: false, isDeleted: false, instrumentId: 2 }
        ])('carries an offline split to an owned household account only from an owned source: %j', ({ isOwn, isDeleted, instrumentId }) =>
            Effect.gen(function* () {
                const { deviceB, clouds, memberDb, phone, tablet, member } = yield* startHouseholdWithMember;
                const memberClouds = { personal: new FakeCloudTransport(), household: clouds.household };
                const source = isOwn ? phone : member;
                const sourceDb = isOwn ? testDb : memberDb;
                const sourceClouds = isOwn ? clouds : memberClouds;

                yield* source.seed.accountPair();
                yield* source.bank('tx-expense');
                yield* uploadDevice(sourceDb, sourceClouds);
                yield* shareAndUpload(sourceDb, sourceClouds, yield* source.accountId());

                const destination = yield* phone.seed.account({ title: 'Destination', externalId: 'destination', instrumentId });
                yield* uploadDevice(testDb, clouds);
                yield* shareAndUpload(testDb, clouds, destination.id);
                yield* syncBoth(deviceB, clouds);
                yield* tablet.save('tx-expense', { amounts: [3, 7] }, 60);

                if (isDeleted) {
                    yield* tablet.edit('UPDATE accounts SET deleted_at = 1 WHERE id = ?', yield* tablet.accountId());
                }

                yield* phone.move('tx-expense', 'destination');
                yield* uploadDevice(testDb, clouds);
                expectNoRejections(yield* pullHousehold(deviceB, clouds, 'tablet'));

                yield* tablet.expectAmounts('tx-expense', isOwn ? [3 * PRECISION, 7 * PRECISION] : [AMOUNT]);
                expect(
                    yield* tablet.column(
                        'SELECT DISTINCT a.external_id AS value FROM transaction_entries e JOIN accounts a ON a.id = e.account_id'
                    )
                ).toEqual(['destination']);
                yield* expectLedgers(testDb, deviceB, memberDb);
            })
        );

        it.effect('keeps another member transfer leg when deletion is requested', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startSharedTransfer(SyncZoneRoleEnum.PARTICIPANT);
                expectNoRejections(yield* pullHousehold(deviceB, clouds, 'member-delete'));
                const [transaction] = yield* queryRows<{ readonly id: number }>(deviceB, 'SELECT id FROM transactions');
                yield* Effect.flatMap(TransactionService, service => service.deleteById(transaction.id)).pipe(
                    Effect.provide(TransactionService.layer),
                    Effect.provideService(Db, deviceB)
                );
                expect(yield* countRows(deviceB, 'transactions')).toBe(1);
                expect(yield* queryRows(deviceB, 'SELECT amount FROM transaction_entries')).toEqual([{ amount: SHARED_AMOUNT }]);
            })
        );

        it.effect('does not show a leg as its own transaction while its held home waits for an account', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startSharedTransfer(SyncZoneRoleEnum.PARTICIPANT);
                const records = [...clouds.personal.pull('split'), ...clouds.household.pull('split')].flatMap(batch => batch.records);
                const isSavingsAccount = (record: (typeof records)[number]) =>
                    openRecord(record).recordType === 'Account' && openRecord(record).encryptedFields['title'] === 'Savings';
                const home = records.filter(record => openRecord(record).encryptedFields['title'] === 'Top up savings');
                const leg = records.filter(record => openRecord(record).recordType === 'TransactionLeg');
                const savings = records.filter(isSavingsAccount);
                const rest = records.filter(record => ![...home, ...leg, ...savings].includes(record));
                const deliver = (batch: readonly SyncIncomingRecordInterface[]) =>
                    onDevice(
                        deviceB,
                        Effect.flatMap(SyncApplyService, service => service.apply({ records: batch, deletions: [] }))
                    );
                const category = (recordName: string, parentSyncId?: string) => ({
                    systemFields: null,
                    record: {
                        recordType: SyncRecordTypeEnum.CATEGORY,
                        recordName,
                        zone: HOUSEHOLD_SYNC_ZONE,
                        schemaVersion: SYNC_RECORD_SCHEMA_VERSION,
                        encryptedFields: { icon: 'Tag', title: recordName, ...(parentSyncId !== undefined && { parentSyncId }) }
                    }
                });
                const categorizedLeg = yield* Effect.forEach(leg, record => editFirstEntry(record, { categorySyncId: 'late-child' }));
                const transfers = queryRows(deviceB, "SELECT id FROM transactions WHERE type = 'TRANSFER'");

                yield* resetTestDb(deviceB);
                yield* deliver(rest);
                yield* deliver([category('late-child', 'late-parent')]);
                yield* deliver(categorizedLeg);
                yield* deliver([category('late-parent'), ...home]);
                expect(yield* transfers).toEqual([]);
                yield* deliver(savings);
                expect(yield* transfers).toHaveLength(1);
                expect(yield* countRows(deviceB, 'sync_pending')).toBe(0);
            })
        );

        it.effect('uses the current participant display name for a private side', () =>
            Effect.gen(function* () {
                yield* startSharedTransfer(SyncZoneRoleEnum.PARTICIPANT);
                const context = makeSyncServiceContext(testDb);
                context.transport.behavior.participants = participantsFor(ICloudParticipantRole.OWNER).map(participant => ({
                    ...participant,
                    isCurrentUser: true
                }));
                yield* context.run(
                    Effect.gen(function* () {
                        const { savedBatches } = context.transport.calls;
                        const savedLegs = () => flattenBatches(savedBatches).filter(record => record.recordType === 'TransactionLeg');
                        yield* testDb.$client.unsafe("UPDATE transactions SET comment = 'owner refresh' WHERE title = 'Top up savings'");
                        const service = yield* syncService;
                        yield* reconfigureAndAcknowledgeMeta(context, service);
                        const legs = savedLegs();
                        expect(legs).toHaveLength(1);
                        expect(legs[0].encryptedFields['privateOwnerName']).toBe('Owner Person');
                        yield* service.handleSentChanges(sentEvent({ savedRecords: savedFrom(flattenBatches(savedBatches), 'saved') }));
                        context.transport.behavior.isParticipantLookupFailing = true;
                        yield* service.reconfigure;
                        yield* testDb.$client.unsafe("UPDATE transactions SET comment = 'offline edit' WHERE title = 'Top up savings'");
                        yield* service.drain;
                        const resentLegs = savedLegs();
                        expect(resentLegs).toHaveLength(2);
                        expect(resentLegs[1].encryptedFields['privateOwnerName']).toBe('Owner Person');
                    })
                );
            })
        );
        it.effect('does not resurrect owner deletions arriving in separate fetch batches', () =>
            Effect.gen(function* () {
                const { clouds } = yield* startSharedTransfer(SyncZoneRoleEnum.PARTICIPANT);
                const [legId] = yield* legIds;
                const [homeId] = yield* phoneReads.column<string>("SELECT sync_id AS value FROM transactions WHERE type = 'TRANSFER'");
                clouds.household.remove('TransactionLeg', HOUSEHOLD_SYNC_ZONE, legId);
                clouds.personal.remove('Transaction', PERSONAL_SYNC_ZONE, homeId);
                yield* makeSyncServiceContext(testDb).run(
                    Effect.gen(function* () {
                        const apply = yield* SyncApplyService;
                        const result = yield* apply.apply({
                            records: [],
                            deletions: [{ recordType: 'TransactionLeg', recordName: legId, zone: HOUSEHOLD_SYNC_ZONE }]
                        });
                        yield* uploadDevice(testDb, clouds);
                        expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE).has(legId)).toBe(false);
                        yield* apply.apply({
                            records: [],
                            deletions: [{ recordType: 'Transaction', recordName: homeId, zone: PERSONAL_SYNC_ZONE }]
                        });
                        yield* apply.enqueueOwnerTransfers(result.ownerTransferRetries);
                        yield* uploadDevice(testDb, clouds);
                        expect(clouds.personal.inventory(PERSONAL_SYNC_ZONE).has(homeId)).toBe(false);
                    })
                );
            })
        );
        it.effect('replays a fetched owner leg deletion after a kill before did-fetch', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, legId, deletion, start } = yield* startOwnerLegDeletion;
                expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE).has(legId)).toBe(false);
                const context = makeSyncServiceContext(testDb);
                context.store.holder.state = { ...context.store.holder.state, sharedStateSerialization: 'before-deletion' };
                yield* context.run(
                    Effect.gen(function* () {
                        const service = yield* start(context);
                        yield* service.handleFetchedChanges(deletion);
                        yield* service.handleStateSerialization({ scope: ICloudSyncScope.SHARED, stateSerialization: 'after-deletion' });
                        expect(context.store.holder.state.sharedStateSerialization).toBe('before-deletion');
                    })
                );
                const restarted = makeSyncServiceContext(testDb, context.store);
                yield* restarted.run(
                    Effect.gen(function* () {
                        expect(yield* countRows(testDb, "sync_outbox WHERE record_type = 'Transaction' AND operation = 'SAVE'")).toBe(0);
                        expect(restarted.store.holder.state.sharedStateSerialization).toBe('before-deletion');
                        const service = yield* start(restarted);
                        yield* service.handleFetchedChanges(deletion);
                        yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                        expect(
                            flattenBatches(restarted.transport.calls.sharedSavedBatches).some(record => record.recordName === legId)
                        ).toBe(true);
                        yield* uploadDevice(testDb, clouds);
                        expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE).has(legId)).toBe(true);
                        yield* service.handleStateSerialization({ scope: ICloudSyncScope.SHARED, stateSerialization: 'after-flush' });
                        expect(restarted.store.holder.state.sharedStateSerialization).toBe('after-flush');
                    })
                );
                expectNoRejections(yield* pullHousehold(deviceB, clouds, 'member-after-resend'));
                yield* expectLedgers(deviceB, testDb);
            })
        );

        it.effect('flushes a resumed owner leg deletion after a kill without redelivery', () =>
            Effect.gen(function* () {
                const { deviceB, clouds, legId, start } = yield* startOwnerLegDeletion;
                const heldDeletion = `sync_pending WHERE sync_id = '${legId}' AND missing_record_type = 'SchemaVersion'`;
                yield* testDb.$client.unsafe(
                    "INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, payload) VALUES (?1, ?2, 'TransactionLeg', 'SchemaVersion', ?1, json_object('deletion', json('true'), 'recordType', 'TransactionLeg', 'recordName', ?2, 'zone', ?1))",
                    [HOUSEHOLD_SYNC_ZONE, legId]
                );
                const context = makeSyncServiceContext(testDb);
                yield* context.run(start(context));
                expect(yield* countRows(testDb, heldDeletion)).toBe(1);
                const restarted = makeSyncServiceContext(testDb, context.store);
                yield* restarted.run(
                    Effect.gen(function* () {
                        const service = yield* start(restarted);
                        yield* service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE });
                        yield* uploadDevice(testDb, clouds);
                    })
                );
                expect(clouds.household.inventory(HOUSEHOLD_SYNC_ZONE).has(legId)).toBe(true);
                expect(yield* countRows(testDb, heldDeletion)).toBe(0);
                expectNoRejections(yield* pullHousehold(deviceB, clouds, 'member-after-resume'));
                yield* expectLedgers(deviceB, testDb);
            })
        );

        it.effect('keeps a held leg record when its owner transfer retry is flushed', () =>
            Effect.gen(function* () {
                yield* testDb.$client.unsafe(
                    "INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, payload) VALUES (?1, 'held-leg', 'TransactionLeg', 'SchemaVersion', ?1, '{\"schemaVersion\":2}')",
                    [HOUSEHOLD_SYNC_ZONE]
                );
                yield* makeSyncServiceContext(testDb).run(
                    Effect.flatMap(SyncApplyService, apply =>
                        apply.enqueueOwnerTransfers([{ linkId: 'held-leg', zone: HOUSEHOLD_SYNC_ZONE }])
                    )
                );
                expect(yield* countRows(testDb, "sync_pending WHERE sync_id = 'held-leg'")).toBe(1);
            })
        );

        it.effect('clears the fetching status when the did-fetch owner transfer flush fails', () =>
            Effect.gen(function* () {
                const { deletion, start } = yield* startOwnerLegDeletion;
                const context = makeSyncServiceContext(testDb);
                const exit = yield* context.run(
                    Effect.gen(function* () {
                        const service = yield* start(context);
                        expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.IDLE);
                        yield* service.handleFetchedChanges(deletion);
                        yield* service.handleWillFetch({ scope: ICloudSyncScope.PRIVATE });
                        expect(appAtomRegistry.get(cloudSyncStatusAtom).status).toBe(CloudSyncStatusEnum.SYNCING);

                        yield* testDb.$client.unsafe(
                            "CREATE TRIGGER fail_outbox_insert BEFORE INSERT ON sync_outbox BEGIN SELECT RAISE(ABORT, 'flush failed'); END"
                        );

                        return yield* Effect.exit(service.handleDidFetch({ scope: ICloudSyncScope.PRIVATE }));
                    })
                );
                yield* testDb.$client.unsafe('DROP TRIGGER fail_outbox_insert');
                expect(Exit.isFailure(exit)).toBe(true);
                expect(appAtomRegistry.get(cloudSyncStatusAtom).status).not.toBe(CloudSyncStatusEnum.SYNCING);
            })
        );

        it.effect('never sends the private leg of a shared-to-private transfer to the member', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startSharedTransfer(SyncZoneRoleEnum.PARTICIPANT);

                expectNoRejections(yield* pullHousehold(deviceB, clouds, 'member-device'));
                yield* expectTitleZones(deviceB, 'accounts', [['Joint', HOUSEHOLD_SYNC_ZONE]]);
                expect(yield* countRows(deviceB, `transactions`)).toBe(1);
                expect(yield* queryRows(deviceB, `SELECT amount FROM transaction_entries`)).toEqual([{ amount: SHARED_AMOUNT }]);
                expect(yield* countRows(deviceB, `tags`)).toBe(0);
                expect(yield* countRows(deviceB, `sync_pending`)).toBe(0);

                const member = readsOf(deviceB);
                const everythingStored = (yield* member.column<string>('SELECT payload AS value FROM sync_record')).join('\n');

                for (const privateString of PRIVATE_STRINGS) {
                    expect(everythingStored).not.toContain(privateString);
                }

                yield* member.expectCount(
                    `sync_record WHERE record_type = 'TransactionLeg' AND json_extract(payload, '$.encryptedFields.privateOwnerName') IS NULL`,
                    1
                );

                yield* testDb.$client.unsafe(`UPDATE transactions SET comment = 'edited private memo' WHERE comment = 'private memo'`);
                yield* uploadDevice(testDb, clouds);

                const afterPrivateEdit = yield* pullHousehold(deviceB, clouds, 'member-device');

                expect(afterPrivateEdit.flatMap(result => Object.keys(result.touched))).toEqual([]);
                yield* phoneReads.expectCount(
                    'transaction_entries e JOIN accounts a ON a.id = e.account_id WHERE e.sync_zone <> a.sync_zone',
                    0
                );
                yield* expectLedgers(deviceB, testDb);
            })
        );

        it.effect('joins the shared leg back into the whole transfer on the owner second device', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startSharedTransfer(SyncZoneRoleEnum.OWNER);

                expectNoRejections(yield* pullHousehold(deviceB, clouds, 'owner-b'));
                expect(yield* countRows(deviceB, `transactions WHERE sync_zone = '${HOUSEHOLD_SYNC_ZONE}'`)).toBe(1);

                expectNoRejections(yield* pullZones(deviceB, clouds.personal, 'owner-b', [PERSONAL_SYNC_ZONE], { order: 'reverse' }));
                expect(yield* countRows(deviceB, `transactions WHERE title = 'Top up savings'`)).toBe(1);
                expect(yield* countRows(deviceB, `transactions WHERE sync_zone = '${HOUSEHOLD_SYNC_ZONE}'`)).toBe(0);
                const legs = yield* queryRows(
                    deviceB,
                    `SELECT e.sync_zone AS zone, e.amount FROM transaction_entries e JOIN transactions t ON t.id = e.transaction_id
                        WHERE t.title = 'Top up savings' ORDER BY e.amount`
                );
                expect(legs).toEqual([
                    { zone: PERSONAL_SYNC_ZONE, amount: PRIVATE_AMOUNT },
                    { zone: HOUSEHOLD_SYNC_ZONE, amount: SHARED_AMOUNT }
                ]);
                yield* expectLedgers(deviceB, testDb);
            })
        );

        it.effect('keeps a newer held home record when the leg of an earlier save is acknowledged late', () =>
            Effect.gen(function* () {
                yield* startSharedTransfer(SyncZoneRoleEnum.PARTICIPANT);

                const context = makeSyncServiceContext(testDb);

                yield* context.run(
                    Effect.gen(function* () {
                        const countHeld = countRows(testDb, `sync_pending WHERE missing_record_type = 'SchemaVersion'`);

                        yield* testDb.$client.unsafe(`UPDATE transactions SET comment = 'editing' WHERE title = 'Top up savings'`);

                        const service = yield* syncService;

                        yield* reconfigureAndAcknowledgeMeta(context, service);

                        const sent = flattenBatches(context.transport.calls.savedBatches);
                        const home = sent.filter(record => record.recordType === 'Transaction').slice(0, 1);
                        const legs = sent.filter(record => record.recordType === 'TransactionLeg');

                        yield* service.handleSentChanges(sentEvent({ savedRecords: savedFrom(home, 'home') }));
                        const newer = home.map(record => ({ ...record, encryptedFields: {}, schemaVersion: 999, systemFields: 'newer' }));
                        yield* service.handleFetchedChanges(fetchedEvent(newer));
                        expect(yield* countHeld).toBe(1);

                        yield* service.handleSentChanges(sentEvent({ savedRecords: savedFrom(legs, 'leg') }));
                        expect(yield* countHeld).toBe(1);
                    })
                );
            })
        );
    });
});
