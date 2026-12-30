import {
    CloudSyncEventKindEnum,
    CloudSyncStatusEnum,
    HouseholdShareService,
    HouseholdShareStateEnum,
    ICloudShareChange,
    ICloudShareOutcome,
    ICloudSyncScope,
    ICloudZoneChangeReason
} from '@budgie/cloud-sync';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { expectSwitched, openOldPhones, settlePhones } from '../../harness/cloud/cloud-phones';
import { LIVE } from '../../harness/cloud/own-program-checks';
import { onShareDevice } from '../../harness/cloud/share-harness';

import type { CloudPhone } from '../../harness/cloud/cloud-phones';
import type { FakeICloud } from '../../harness/cloud/fake-icloud';
import type { Db } from '@budgie/contracts';
import type * as Context from 'effect/Context';

const FAMILY_ZONE = 'household-v3';

const accept = Effect.fnUntraced(function* (cloud: FakeICloud, partner: CloudPhone) {
    cloud.find('_a', FAMILY_ZONE)?.members?.add(partner.person);
    yield* partner.push({
        kind: CloudSyncEventKindEnum.SHARE_ACCEPTED,
        event: { zoneName: FAMILY_ZONE, ownerName: '_a', outcome: ICloudShareOutcome.ACCEPTED }
    });
});

const stopSharing = (cloud: FakeICloud) => {
    const family = cloud.find('_a', FAMILY_ZONE);

    if (family !== undefined) {
        family.members = null;
    }
};

const shareFirstAccount = Effect.fnUntraced(function* (phone: CloudPhone) {
    const [syncId] = yield* phone.column<string>(
        `SELECT sync_id AS value FROM accounts WHERE sync_zone = 'personal' AND external_id = 'mono-from'`
    );

    yield* phone.share(syncId);

    return syncId;
});

const expectSeen = (phone: CloudPhone, person: string, accounts: number, payments: number) =>
    Effect.all([
        phone.expectCount(`accounts WHERE sync_zone = '${person}' AND deleted_at IS NULL`, accounts),
        phone.expectCount(`transactions WHERE sync_zone = '${person}' AND deleted_at IS NULL`, payments)
    ]);

const copiesOf = (cloud: FakeICloud, person: string) => cloud.names('_a', FAMILY_ZONE).filter(name => name.startsWith(`copy/${person}/`));

const sharing = <A, E>(
    { database }: Pick<CloudPhone, 'database'>,
    run: (service: Context.Service.Shape<typeof HouseholdShareService>) => Effect.Effect<A, E, Db>
) => onShareDevice(database, Effect.flatMap(HouseholdShareService, run));

const accountStates = (phone: CloudPhone) =>
    Effect.gen(function* () {
        const ids = yield* phone.column<number>(
            `SELECT id AS value FROM accounts WHERE deleted_at IS NULL ORDER BY sync_zone = 'personal' DESC, external_id, id`
        );
        const statuses = yield* Effect.forEach(ids, id => sharing(phone, service => service.findAccountShareStatus(id)));

        expect(statuses.every(({ isAvailable }) => isAvailable)).toBe(true);

        return statuses.map(({ state }) => state);
    });

const { PRIVATE, SHARED_BY_ME, SHARED_BY_OTHER } = HouseholdShareStateEnum;

const openFamilyOf = Effect.fnUntraced(function* (names: readonly string[]) {
    const { cloud, phones } = yield* openOldPhones(names);
    const [phone] = phones;
    const partner = phones.find(({ person }) => person === '_b') ?? phone;

    yield* settlePhones(cloud, phones);
    yield* phone.act(service => service.invite());
    yield* accept(cloud, partner);
    yield* settlePhones(cloud, phones);
    yield* shareFirstAccount(phone);
    yield* shareFirstAccount(partner);
    expect(yield* settlePhones(cloud, phones)).toBeLessThan(6);

    for (const each of phones) {
        yield* expectSeen(each, each.person === '_a' ? '_b' : '_a', 1, 2);
    }

    return { cloud, phones };
});

const openFamily = Effect.map(openFamilyOf(['a1', 'a2', 'b1']), ({ cloud, phones }) => {
    const [phone, tablet, partner] = phones;

    return { cloud, phones, phone, tablet, partner };
});

const addHiddenAccount = Effect.fnUntraced(function* (cloud: FakeICloud, phones: readonly CloudPhone[], phone: CloudPhone) {
    const { id } = yield* phone.seed.account({ title: 'Hidden' });
    const [accountId] = yield* phone.column<string>(
        `SELECT sync_id AS value FROM accounts WHERE sync_zone = 'personal' AND external_id = 'mono-to'`
    );
    const [paymentId] = yield* phone.column<string>(`SELECT sync_id AS value FROM transactions WHERE external_id = '${phone.name}-income'`);
    const [sharedPaymentId] = yield* phone.column<string>(
        `SELECT sync_id AS value FROM transactions WHERE external_id = '${phone.name}-expense'`
    );

    yield* phone.run(`UPDATE accounts SET title_search = LOWER(title) WHERE id = ${id}`);
    yield* settlePhones(cloud, phones);

    return {
        accountId,
        paymentId,
        sharedPaymentId,
        listSaves: (syncId: string) => cloud.saves.filter(save => save.endsWith(`copy/${phone.person}/${syncId}`)),
        hide: (syncId: string) =>
            Effect.andThen(
                phone.run(`UPDATE transactions SET to_account_id = IIF(to_account_id IS NULL, NULL, ${id}),
                    from_account_id = IIF(from_account_id IS NULL, NULL, ${id}) WHERE sync_id = '${syncId}'`),
                phone.edit(`UPDATE transaction_entries SET account_id = ${id}
                    WHERE transaction_id = (SELECT id FROM transactions WHERE sync_id = '${syncId}')`)
            )
    };
});

const expectApart = Effect.fnUntraced(function* (cloud: FakeICloud, phones: readonly CloudPhone[]) {
    const [phone, tablet, partner] = phones;

    yield* expectSeen(phone, '_b', 0, 0);
    yield* expectSeen(tablet, '_b', 0, 0);
    yield* expectSeen(partner, '_a', 0, 0);
    yield* expectSwitched(cloud, [phone, tablet]);
    yield* expectSwitched(cloud, [partner]);
});

it.effect('a partner sees what is shared, and leaving makes it disappear on both sides', () =>
    Effect.gen(function* () {
        const { cloud, phones, partner } = yield* openFamily;
        const mine = yield* partner.column(LIVE);

        yield* partner.act(service => service.leaveHousehold());
        yield* expectSeen(partner, '_a', 0, 0);
        expect(copiesOf(cloud, '_b')).toEqual([]);
        yield* settlePhones(cloud, phones);
        yield* expectApart(cloud, phones);
        expect(yield* partner.column(LIVE)).toEqual(mine);

        yield* accept(cloud, partner);
        yield* settlePhones(cloud, phones);
        yield* expectSeen(partner, '_a', 1, 2);
        yield* expectSeen(phones[0], '_b', 0, 0);
        yield* shareFirstAccount(partner);
        yield* settlePhones(cloud, phones);
        yield* expectSeen(phones[0], '_b', 1, 2);
        yield* expectSeen(phones[1], '_b', 1, 2);
    })
);

it.effect('a removed person loses the shared data and their copies are deleted', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone } = yield* openFamily;

        yield* phone.act(service => service.removeParticipant('_b'));
        yield* expectSeen(phone, '_b', 0, 0);
        yield* settlePhones(cloud, phones);
        yield* expectApart(cloud, phones);
        expect(copiesOf(cloud, '_b')).toEqual([]);
        expect(copiesOf(cloud, '_a').length).toBeGreaterThan(2);
    })
);

it.effect('the owner deletes nothing while iCloud does not tell who the members are', () =>
    Effect.gen(function* () {
        const { cloud, phones, partner } = yield* openFamily;
        const copies = copiesOf(cloud, '_b');

        cloud.isHidingIds = true;
        cloud.find('_a', FAMILY_ZONE)?.members?.delete(partner.person);
        yield* settlePhones(cloud, phones);
        expect(copiesOf(cloud, '_b')).toEqual(copies);
        cloud.isHidingIds = false;
        yield* settlePhones(cloud, phones);
        yield* expectApart(cloud, phones);
        expect(copiesOf(cloud, '_b')).toEqual([]);
    })
);

it.effect('the family ends for everybody when the owner stops sharing, and everybody keeps their own data', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone } = yield* openFamily;

        yield* phone.act(service => service.stopHouseholdSharing());
        yield* settlePhones(cloud, phones);
        yield* expectApart(cloud, phones);
        expect(cloud.find('_a', FAMILY_ZONE)).toBeUndefined();
    })
);

it.effect('an invitation accepted before the switch is found after it', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1', 'b1']);
        const [phone, partner] = phones;

        yield* settlePhones(cloud, [phone]);
        yield* phone.act(service => service.invite());
        yield* accept(cloud, partner);
        yield* partner.expectCount(`sync_zone_registry WHERE zone_label = 'household'`, 0);
        yield* shareFirstAccount(phone);
        yield* settlePhones(cloud, phones);
        yield* expectSeen(partner, '_a', 1, 2);
        yield* expectSwitched(cloud, [phone]);
        yield* expectSwitched(cloud, [partner]);
    })
);

it.effect('a family full of iCloud data keeps the own data going', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, partner } = yield* openFamily;

        cloud.fullAccounts.add('_a');
        yield* partner.edit(`UPDATE transactions SET comment = 'Lunch' WHERE external_id = 'b1-expense'`);
        yield* settlePhones(cloud, [partner]);
        yield* phone.expectCount(`transactions WHERE sync_zone = '_b' AND comment = 'Lunch'`, 0);
        cloud.fullAccounts.clear();
        yield* settlePhones(cloud, phones);
        yield* phone.expectCount(`transactions WHERE sync_zone = '_b' AND comment = 'Lunch'`, 1);
    })
);

it.effect('a restored copy does not keep the data of a person who left in the meantime', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet, partner } = yield* openFamily;

        yield* tablet.setOffline(true);
        yield* partner.act(service => service.leaveHousehold());
        yield* settlePhones(cloud, [phone, partner]);
        yield* expectSeen(tablet, '_b', 1, 2);
        yield* tablet.setOffline(false);
        yield* tablet.restoreCopy;
        yield* settlePhones(cloud, phones);
        yield* expectApart(cloud, phones);
    })
);

it.effect('the share switches of accounts and budgets work after the switch', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet, partner } = yield* openFamily;
        const [mineId] = yield* phone.column<number>(
            `SELECT id AS value FROM accounts WHERE external_id = 'mono-from' AND sync_zone = 'personal'`
        );

        for (const each of phones) {
            expect(yield* accountStates(each)).toEqual([SHARED_BY_ME, PRIVATE, SHARED_BY_OTHER]);
        }

        yield* sharing(phone, service => service.unshareAccount(mineId));
        expect(yield* accountStates(phone)).toEqual([PRIVATE, PRIVATE, SHARED_BY_OTHER]);
        yield* phone.run(`INSERT INTO budgets (name, kind, period, period_start_day, use_last_day_of_month, overall_limit, other_limit, instrument_id, sync_id, sync_zone)
            VALUES ('Food', 'MAIN', 'MONTHLY', 1, 0, 100, 10, 1, 'food', 'personal')`);
        yield* sharing(phone, service => service.shareBudget(1));
        yield* settlePhones(cloud, phones);
        yield* expectSeen(partner, '_a', 0, 0);
        yield* partner.expectCount(`budgets WHERE sync_zone = '_a' AND name = 'Food'`, 1);
        expect((yield* sharing(tablet, service => service.findBudgetShareStatus(1))).state).toBe(SHARED_BY_ME);
        expect((yield* sharing(partner, service => service.findBudgetShareStatus(1))).state).toBe(SHARED_BY_OTHER);

        yield* sharing(tablet, service => service.unshareBudget(1));
        yield* settlePhones(cloud, phones);
        yield* partner.expectCount(`budgets WHERE sync_zone = '_a' AND deleted_at IS NULL`, 0);
        expect((yield* sharing(phone, service => service.findBudgetShareStatus(1))).state).toBe(PRIVATE);
        yield* expectSwitched(cloud, [phone, tablet]);
        yield* expectSwitched(cloud, [partner]);
    })
);

it.effect('sharing all accounts covers the accounts of that moment', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, partner } = yield* openFamily;
        const state = sharing(phone, service => service.findShareEverythingState());

        expect(yield* state).toEqual({ isAvailable: true, isEnabled: false, includesLaterAccounts: false });
        yield* sharing(phone, service => service.setShareEverything(true));
        expect((yield* state).isEnabled).toBe(true);

        const later = yield* phone.seed.account({ title: 'Later' });

        yield* settlePhones(cloud, phones);
        yield* partner.expectCount(`accounts WHERE sync_zone = '_a' AND deleted_at IS NULL`, 2);
        expect((yield* state).isEnabled).toBe(false);
        expect((yield* sharing(phone, service => service.findAccountShareStatus(later.id))).state).toBe(PRIVATE);

        yield* phone.run(`UPDATE accounts SET deleted_at = 1 WHERE id = ${later.id}`);
        expect((yield* state).isEnabled).toBe(true);
        yield* sharing(phone, service => service.setShareEverything(false));
        yield* settlePhones(cloud, phones);
        yield* expectSeen(partner, '_a', 0, 0);
    })
);

it.effect('a new account under a shared one is shared without a question', () =>
    Effect.gen(function* () {
        const { phone } = yield* openFamily;
        const [parentId] = yield* phone.column<number>(
            `SELECT id AS value FROM accounts WHERE external_id = 'mono-from' AND sync_zone = 'personal'`
        );
        const child = yield* phone.seed.account({ title: 'Child', parentId });

        yield* sharing(phone, service => service.shareAccountsWithConfirmation([child.id], Effect.die('asked')));
        expect((yield* sharing(phone, service => service.findAccountShareStatus(child.id))).state).toBe(SHARED_BY_ME);
    })
);

it.effect('nothing can be shared until iCloud has space for the own membership', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1']);
        const [phone] = phones;

        yield* settlePhones(cloud, phones);
        cloud.fullAccounts.add('_a');
        yield* phone.act(service => service.invite());
        yield* phone.expectCount(`sync_zone_registry WHERE zone_label = 'household'`, 1);
        expect((yield* sharing(phone, service => service.findShareEverythingState())).isAvailable).toBe(false);
        expect((yield* Effect.exit(sharing(phone, service => service.setShareEverything(true))))._tag).toBe('Failure');
        cloud.fullAccounts.clear();
        yield* settlePhones(cloud, phones);
        expect((yield* sharing(phone, service => service.findShareEverythingState())).isAvailable).toBe(true);
    })
);

it.effect('a share switch tells the sync that an account changed', () =>
    Effect.gen(function* () {
        const { phone } = yield* openFamily;
        const changed: string[] = [];
        const onMutate: typeof phone.database.$onMutate = ({ tables }) => Effect.sync(() => void changed.push(...tables.map(String)));
        const database = new Proxy(phone.database, {
            get: (target, key) => (key === '$onMutate' ? onMutate : Reflect.get(target, key))
        });

        yield* sharing({ database }, service => service.setShareEverything(true));
        expect(changed).toContain('accounts');
    })
);

it.effect('copies in the family zone are emptied when the own zone is lost, until the person shares again', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet, partner } = yield* openFamily;
        const zoneName = yield* phone.zoneLabel;

        [zoneName, 'switch-v3', 'Personal'].forEach(lost => cloud.purge('_a', lost));

        for (const each of [phone, tablet]) {
            yield* each.push({
                kind: CloudSyncEventKindEnum.ZONE_CHANGE,
                event: {
                    scope: ICloudSyncScope.PRIVATE,
                    modified: [],
                    deleted: [{ zoneName, ownerName: '__defaultOwner__', reason: ICloudZoneChangeReason.ENCRYPTED_DATA_RESET }]
                }
            });
        }

        yield* settlePhones(cloud, phones);
        yield* expectSeen(partner, '_a', 0, 0);
        yield* expectSeen(phone, '_b', 1, 2);
        yield* shareFirstAccount(phone);
        yield* settlePhones(cloud, phones);
        yield* expectSeen(partner, '_a', 1, 2);
        yield* expectSwitched(cloud, [phone, tablet]);
    })
);

it.effect('a payment that moved to a private account is not published by a phone that does not know it yet', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet } = yield* openFamily;
        const { accountId, paymentId, hide, listSaves } = yield* addHiddenAccount(cloud, phones, phone);

        yield* hide(paymentId);
        yield* phone.share(accountId);
        yield* phone.sync;
        cloud.hiddenNames.add(paymentId);
        yield* tablet.startFetch;
        yield* tablet.loseEvents(({ kind }) =>
            [CloudSyncEventKindEnum.DID_FETCH, CloudSyncEventKindEnum.STATE_SERIALIZATION].includes(kind)
        );
        cloud.reveal();
        yield* tablet.settle;
        yield* tablet.act(service => service.drain);
        expect(copiesOf(cloud, '_a')).not.toContain(`copy/_a/${paymentId}`);
        yield* tablet.reopen;
        yield* settlePhones(cloud, phones);
        expect(listSaves(paymentId)).toEqual([]);
        yield* expectSwitched(cloud, [phone, tablet]);
    })
);

it.effect('a phone that was offline does not publish to an account that is private again', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet, partner } = yield* openFamily;
        const [accountId] = yield* phone.column<string>(
            `SELECT sync_id AS value FROM accounts WHERE sync_zone = 'personal' AND external_id = 'mono-from'`
        );

        yield* tablet.setOffline(true);
        yield* tablet.bank('a1-expense-offline', { seconds: 800 });
        yield* phone.share(accountId, false);
        yield* phone.sync;
        yield* tablet.setOffline(false);

        const [paymentId] = yield* tablet.column<string>(
            `SELECT sync_id AS value FROM transactions WHERE external_id = 'a1-expense-offline'`
        );

        yield* tablet.act(service => service.drain);
        yield* settlePhones(cloud, [tablet, phone, partner]);
        yield* phone.expectCount(`transactions WHERE external_id = 'a1-expense-offline'`, 1);
        expect(cloud.saves.filter(save => save.endsWith(`copy/_a/${paymentId}`))).toEqual([]);
        yield* expectSeen(partner, '_a', 0, 0);
        yield* expectSwitched(cloud, phones.slice(0, 2));
    })
);

it.effect('a person is removed only after their membership is gone from iCloud', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, partner } = yield* openFamily;
        const remove = phone.ask(service => service.removeParticipant('_b'));

        yield* phone.holdSends(true);
        expect((yield* Effect.exit(remove))._tag).toBe('Failure');
        expect(cloud.find('_a', FAMILY_ZONE)?.members?.has(partner.person)).toBe(true);
        yield* phone.holdSends(false);
        yield* phone.act(service => service.removeParticipant('_b'));
        expect(copiesOf(cloud, '_b')).toEqual([]);
        yield* settlePhones(cloud, phones);
        yield* expectApart(cloud, phones);
    })
);

it.effect('leaving a family that is gone still ends it on this phone', () =>
    Effect.gen(function* () {
        const { cloud, partner } = yield* openFamily;

        cloud.drop('_a', FAMILY_ZONE);
        yield* partner.ask(service => service.stopEngine);
        yield* partner.act(service => service.leaveHousehold());
        yield* expectSeen(partner, '_a', 0, 0);
        yield* partner.expectCount(`sync_zone_registry WHERE zone_label = 'household'`, 0);
        yield* partner.reopen;
        yield* expectSwitched(cloud, [partner]);
    })
);

it.effect('the end of the old share does not end the new family', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, partner } = yield* openFamily;

        yield* phone.push({
            kind: CloudSyncEventKindEnum.SHARE_CHANGED,
            event: { zoneName: 'Household', change: ICloudShareChange.STOPPED }
        });
        yield* settlePhones(cloud, phones);
        yield* expectSeen(partner, '_a', 1, 2);
        yield* expectSeen(phone, '_b', 1, 2);
    })
);

it.effect('records that arrive after the family ended do not bring it back', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, partner } = yield* openFamily;

        yield* partner.edit(`UPDATE transactions SET comment = 'Late' WHERE external_id = 'b1-expense'`);
        yield* partner.sync;
        yield* phone.startFetch;
        yield* phone.act(service => service.stopHouseholdSharing());
        yield* phone.expectCount(`sync_zone_registry WHERE zone_label = 'household'`, 0);
        yield* expectSeen(phone, '_b', 0, 0);
        yield* settlePhones(cloud, phones);
        yield* expectApart(cloud, phones);
    })
);

it.effect('a full family zone does not hold back the own zone', () =>
    Effect.gen(function* () {
        const { cloud, partner } = yield* openFamily;
        const edit = (comment: string) => partner.edit(`UPDATE transactions SET comment = '${comment}' WHERE external_id = 'b1-expense'`);
        const [paymentId] = yield* partner.column<string>(`SELECT sync_id AS value FROM transactions WHERE external_id = 'b1-expense'`);
        const countSaves = () => cloud.saves.filter(save => save.startsWith('_b personal-v3-') && save.endsWith(paymentId)).length;

        cloud.fullAccounts.add('_a');
        yield* edit('First');
        yield* partner.sync;

        const before = countSaves();

        yield* edit('Second');
        yield* partner.act(service => service.drain);
        expect(countSaves()).toBe(before + 1);
    })
);

it.effect('sharing no accounts any more covers archived ones', () =>
    Effect.gen(function* () {
        const { phone } = yield* openFamily;

        yield* sharing(phone, service => service.setShareEverything(true));
        yield* phone.run(`UPDATE accounts SET deleted_at = 1 WHERE external_id = 'mono-to'`);
        yield* sharing(phone, service => service.setShareEverything(false));
        expect((yield* phone.provide(phone.copies.findSharing())).syncIds).toEqual([]);
    })
);

it.effect('a phone that comes back publishes only after it read its own zone again', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openFamilyOf(['a1', 'b1', 'b2']);
        const [owner, phone, tablet] = phones;
        const { accountId, paymentId, hide, listSaves } = yield* addHiddenAccount(cloud, phones, phone);

        cloud.fullAccounts.add('_a');
        yield* tablet.share(accountId);
        yield* tablet.sync;
        yield* hide(paymentId);
        yield* phone.sync;
        cloud.fullAccounts.clear();
        yield* tablet.sync;
        expect(listSaves(paymentId)).toEqual([]);
        yield* settlePhones(cloud, phones);
        yield* expectSeen(owner, '_b', 2, 2);
        yield* expectSwitched(cloud, [phone, tablet]);
    })
);

it.effect('an account is shared only after this phone read its own zone again', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet } = yield* openFamily;
        const { accountId, paymentId, hide, listSaves } = yield* addHiddenAccount(cloud, phones, phone);

        yield* hide(paymentId);
        yield* phone.sync;
        yield* tablet.share(accountId);
        yield* tablet.act(service => service.drain);
        expect(listSaves(paymentId)).toEqual([]);
        yield* settlePhones(cloud, phones);
        yield* expectSeen(phones[2], '_a', 2, 2);
        yield* expectSwitched(cloud, [phone, tablet]);
    })
);

it.effect.each([{ names: ['a1', 'a2', 'b1'] }, { names: ['a1', 'b1', 'b2'] }])(
    'a copy that another phone emptied is not filled again from old data: $names',
    ({ names }) =>
        Effect.gen(function* () {
            const { cloud, phones } = yield* openFamilyOf(names);
            const [phone, tablet] = phones.filter(({ person }) => person === phones[1].person);
            const { sharedPaymentId, hide, listSaves } = yield* addHiddenAccount(cloud, phones, phone);

            yield* hide(sharedPaymentId);
            yield* phone.sync;

            const saves = listSaves(sharedPaymentId);

            cloud.hiddenNames.add(sharedPaymentId);
            yield* tablet.startFetch;
            cloud.reveal();
            yield* tablet.settle;
            expect(listSaves(sharedPaymentId)).toEqual(saves);
            yield* settlePhones(cloud, phones);
            yield* expectSwitched(cloud, [phone, tablet]);
        })
);

it.effect('nothing new is shared while iCloud refuses a change of the own data', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet, partner } = yield* openFamily;
        const { accountId, paymentId, sharedPaymentId, hide, listSaves } = yield* addHiddenAccount(cloud, phones, phone);

        yield* phone.run(`UPDATE transactions SET comment = hex(zeroblob(475000)) WHERE sync_id = '${paymentId}'`);
        yield* hide(paymentId);
        yield* phone.edit(`UPDATE transactions SET comment = 'Waits' WHERE external_id = 'a1-extra'`);
        yield* phone.share(accountId);
        yield* phone.sync;
        yield* phone.sync;
        yield* hide(sharedPaymentId);
        yield* phone.sync;
        yield* partner.sync;
        yield* expectSeen(partner, '_a', 1, 1);
        yield* partner.expectCount(`transactions WHERE comment = 'Waits'`, 0);
        yield* tablet.sync;
        expect(listSaves(paymentId)).toEqual([]);
        yield* phone.edit(`UPDATE transactions SET comment = 'Short' WHERE sync_id = '${paymentId}'`);
        yield* settlePhones(cloud, phones);
        yield* expectSeen(partner, '_a', 2, 1);
        yield* partner.expectCount(`transactions WHERE comment = 'Waits'`, 1);
        yield* expectSwitched(cloud, [phone, tablet]);
    })
);

it.effect.each([{ isMemberThere: false }, { isMemberThere: true }])(
    'a second invitation with the same zone name changes nothing in the first family: member there $isMemberThere',
    ({ isMemberThere }) =>
        Effect.gen(function* () {
            const { cloud, phones, phone, partner } = yield* openFamily;
            const family = cloud.zones.get(`_a|${FAMILY_ZONE}`);
            const membership = family?.records.get('copy/_b/member');

            cloud.drop('_a', FAMILY_ZONE);

            const other = cloud.ensure('_c', FAMILY_ZONE);

            other.members = new Set(['_c', '_b']);

            if (family !== undefined && membership !== undefined) {
                cloud.zones.set(`_a|${FAMILY_ZONE}`, family);

                if (isMemberThere) {
                    const doc = JSON.stringify({ recordType: 'Member', copy: { value: null, member: 'other' } });

                    other.records.set('copy/_b/member', { ...membership, fields: { doc }, version: 0 });
                }
            }

            yield* partner.edit(`UPDATE transactions SET comment = 'Lunch' WHERE external_id = 'b1-expense'`);
            yield* settlePhones(cloud, phones);
            expect(family?.records.get('copy/_b/member')).toEqual(membership);
            yield* expectSeen(phone, '_b', 1, 2);
            yield* phone.expectCount(`transactions WHERE sync_zone = '_b' AND comment = 'Lunch'`, 0);
            other.members = new Set(['_c']);
            yield* settlePhones(cloud, phones);
            yield* phone.expectCount(`transactions WHERE sync_zone = '_b' AND comment = 'Lunch'`, 1);
            yield* expectSwitched(cloud, [partner]);
        })
);

it.effect('a new family waits until the former one is deleted', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, partner } = yield* openFamily;

        cloud.isDeleteHeld = true;
        stopSharing(cloud);
        yield* phone.push({
            kind: CloudSyncEventKindEnum.SHARE_CHANGED,
            event: { zoneName: FAMILY_ZONE, change: ICloudShareChange.STOPPED }
        });
        yield* expectSeen(phone, '_b', 0, 0);
        expect((yield* Effect.exit(phone.ask(service => service.invite())))._tag).toBe('Failure');
        cloud.isDeleteHeld = false;
        yield* phone.act(service => service.invite());
        expect(copiesOf(cloud, '_b')).toEqual([]);
        yield* settlePhones(cloud, phones);
        yield* expectApart(cloud, phones);
        yield* expectSeen(partner, '_a', 0, 0);
    })
);

it.effect('leaving also deletes copies that are still on their way, and the membership first', () =>
    Effect.gen(function* () {
        const { cloud, phones, partner } = yield* openFamily;

        yield* partner.bank('b1-expense-late', { seconds: 900 });
        yield* partner.startFetch;
        yield* partner.holdSends(true);
        yield* partner.settle;
        yield* partner.holdSends(false);
        yield* partner.act(service => service.leaveHousehold());
        expect(copiesOf(cloud, '_b')).toEqual([]);
        expect([...(cloud.find('_a', FAMILY_ZONE)?.deleted.keys() ?? [])][0]).toBe('copy/_b/member');
        yield* settlePhones(cloud, phones);
        yield* expectApart(cloud, phones);
    })
);

it.effect.each([{ isAnsweredLate: false }, { isAnsweredLate: true }])(
    'a fetch that failed does not count as read, and publishing goes on once the network is back: answered late $isAnsweredLate',
    ({ isAnsweredLate }) =>
        Effect.gen(function* () {
            const { cloud, phones } = yield* openFamilyOf(['a1', 'b1', 'b2']);
            const [owner, phone, tablet] = phones;
            const { hide, listSaves } = yield* addHiddenAccount(cloud, phones, phone);

            yield* tablet.setNetwork({ isAnsweredLate });
            cloud.fullAccounts.add('_a');
            yield* tablet.bank('b1-expense-new', { seconds: 900 });
            yield* tablet.sync;

            const [paymentId] = yield* tablet.column<string>(
                `SELECT sync_id AS value FROM transactions WHERE external_id = 'b1-expense-new'`
            );

            yield* phone.sync;
            yield* hide(paymentId);
            yield* phone.sync;
            cloud.fullAccounts.clear();
            yield* tablet.setOffline(true);
            yield* tablet.sync;
            yield* tablet.setOffline(false);
            yield* tablet.act(service => service.drain);
            expect(listSaves(paymentId)).toEqual([]);
            yield* tablet.edit(`UPDATE transactions SET comment = 'Lunch' WHERE external_id = 'b1-expense'`);
            yield* tablet.sync;
            yield* owner.sync;
            yield* owner.expectCount(`transactions WHERE sync_zone = '_b' AND comment = 'Lunch'`, 1);
            expect(listSaves(paymentId)).toEqual([]);
            yield* settlePhones(cloud, phones);
            yield* expectSwitched(cloud, [phone, tablet]);
        })
);

it.effect.each([{ isAnsweredLate: false }, { isAnsweredLate: true }])(
    'copies are published as soon as the own zone was read, without another sync: answered late $isAnsweredLate',
    ({ isAnsweredLate }) =>
        Effect.gen(function* () {
            const { cloud, phones, phone } = yield* openFamily;
            const { accountId, paymentId, listSaves } = yield* addHiddenAccount(cloud, phones, phone);

            yield* phone.setNetwork({ isAnsweredLate });
            yield* phone.share(accountId);
            yield* phone.act(service => service.drain);
            expect(listSaves(paymentId)).toHaveLength(1);
        })
);

it.effect('stopping the family ends it here also when its zone cannot be deleted, and changes nothing when iCloud is not reached', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet } = yield* openFamily;

        yield* phone.setOffline(true);
        expect((yield* Effect.exit(phone.ask(service => service.stopHouseholdSharing())))._tag).toBe('Failure');
        yield* phone.setOffline(false);
        yield* phone.sync;
        yield* expectSeen(phone, '_b', 1, 2);

        cloud.isDeleteHeld = true;
        yield* phone.act(service => service.stopHouseholdSharing());
        yield* expectSeen(phone, '_b', 0, 0);
        yield* phone.expectCount(`sync_zone_registry WHERE zone_label = 'household'`, 0);
        yield* tablet.edit(`UPDATE transactions SET comment = 'Late' WHERE external_id = 'a1-expense'`);
        yield* tablet.sync;
        yield* phone.sync;
        yield* phone.expectCount(`sync_zone_registry WHERE zone_label = 'household'`, 0);
        yield* expectSeen(phone, '_b', 0, 0);
        cloud.isDeleteHeld = false;
        yield* settlePhones(cloud, phones);
        yield* expectApart(cloud, phones);
        expect(cloud.find('_a', FAMILY_ZONE)).toBeUndefined();
    })
);

it.effect(
    'a family that the owner stops ends completely or stays complete when the app dies in the middle of it',
    () =>
        Effect.gen(function* () {
            let steps = 2;
            let ended = 0;

            for (let step = 2; step <= steps; step += 1) {
                const { cloud, phones, phone } = yield* openFamily;

                yield* phone.crashAfter(step);
                yield* phone.act(service => service.stopHouseholdSharing());
                steps = phone.calls.isDead ? step + 1 : step;

                const isStopped = cloud.find('_a', FAMILY_ZONE)?.members?.has('_b') !== true;

                yield* phone.reopen;
                yield* settlePhones(cloud, phones);
                expect(phone.store.state.isHouseholdCleanupPending).toBe(false);

                if (isStopped) {
                    ended += 1;
                    yield* expectApart(cloud, phones);
                    expect(cloud.find('_a', FAMILY_ZONE)).toBeUndefined();
                } else {
                    yield* expectSeen(phone, '_b', 1, 2);
                    yield* expectSeen(phones[2], '_a', 1, 2);
                }
            }

            expect(steps - 1).toBeGreaterThan(ended);
            expect(ended).toBeGreaterThan(3);
        }),
    120_000
);

it.effect('a sharing record that cannot be read takes nothing away, and a readable one is used', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, partner } = yield* openFamily;
        const records = cloud.find('_a', yield* phone.zoneLabel)?.records;
        const record = records?.get('sharing');

        expect(record).toBeDefined();

        if (record !== undefined) {
            records?.set('sharing', { ...record, fields: { doc: 'broken' } });
        }

        yield* phone.run(`DELETE FROM sync_record WHERE sync_id = 'sharing'`);
        yield* phone.edit(`UPDATE transactions SET comment = 'Lunch' WHERE external_id = 'a1-expense'`);
        yield* phone.sync;
        yield* partner.sync;
        yield* expectSeen(partner, '_a', 1, 2);

        if (record !== undefined) {
            records?.set('sharing', record);
        }

        yield* settlePhones(cloud, phones);
        yield* expectSeen(partner, '_a', 1, 2);
        yield* partner.expectCount(`transactions WHERE sync_zone = '_a' AND comment = 'Lunch'`, 1);
    })
);

it.effect('many copies that have to wait do not hold back a removal', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, partner } = yield* openFamily;
        const { paymentId, hide } = yield* addHiddenAccount(cloud, phones, phone);

        yield* Effect.forEach(Array.from({ length: 220 }), (_item, index) => phone.bank(`a1-expense-${index}`, { seconds: 1000 + index }));
        yield* settlePhones(cloud, phones);
        yield* expectSeen(partner, '_a', 1, 222);

        const [lastId] = yield* phone.column<string>(
            `SELECT MAX(sync_id) AS value FROM transactions WHERE sync_zone = 'personal' AND external_id LIKE 'a1-expense%'`
        );

        yield* phone.edit(`UPDATE transactions SET comment = hex(zeroblob(475000)) WHERE sync_id = '${paymentId}'`);
        yield* phone.edit(`UPDATE transactions SET comment = 'Waits' WHERE external_id LIKE 'a1-expense%'`);
        yield* hide(lastId);
        yield* phone.sync;
        yield* phone.sync;
        yield* partner.sync;
        yield* expectSeen(partner, '_a', 1, 221);
        yield* partner.expectCount(`transactions WHERE comment = 'Waits'`, 0);
    })
);

it.effect('a read that fails for a moment is not an error, and the copies follow', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, partner } = yield* openFamily;
        const before = phone.statuses.length;

        yield* phone.setNetwork({ isReadFailing: true });
        yield* phone.edit(`UPDATE transactions SET comment = 'Lunch' WHERE external_id = 'a1-expense'`);
        yield* phone.sync;
        yield* phone.reopen;
        yield* phone.setNetwork({ isReadFailing: true });
        yield* phone.sync;
        expect(phone.statuses.slice(before).map(({ status }) => status)).not.toContain(CloudSyncStatusEnum.ERROR);
        expect(phone.failures).toEqual([]);
        yield* phone.setNetwork({ isReadFailing: false });
        yield* settlePhones(cloud, phones);
        yield* partner.expectCount(`transactions WHERE sync_zone = '_a' AND comment = 'Lunch'`, 1);
    })
);

it.effect.each([{ isInviting: true }, { isInviting: false }])(
    'a family that one phone stopped never becomes the start of the next one on another phone: inviting $isInviting',
    ({ isInviting }) =>
        Effect.gen(function* () {
            const { cloud, phones, phone, tablet, partner } = yield* openFamily;

            cloud.isDeleteHeld = true;
            yield* phone.act(service => service.stopHouseholdSharing());
            expect(copiesOf(cloud, '_b')).not.toEqual([]);
            expect(copiesOf(cloud, '_a').length).toBeGreaterThan(1);
            expect((yield* Effect.exit(tablet.ask(service => service.invite())))._tag).toBe('Failure');
            cloud.isDeleteHeld = false;

            if (isInviting) {
                yield* tablet.act(service => service.invite());
                expect(copiesOf(cloud, '_b')).toEqual([]);
                expect(copiesOf(cloud, '_a')).toEqual(['copy/_a/member']);
                yield* expectSeen(tablet, '_b', 0, 0);
                yield* settlePhones(cloud, [phone, tablet]);
                yield* accept(cloud, partner);
                yield* settlePhones(cloud, phones);
                yield* expectSeen(partner, '_a', 0, 0);
                expect(phone.store.state.isHouseholdCleanupPending).toBe(false);
                yield* phone.expectCount(`sync_zone_registry WHERE zone_label = 'household'`, 1);
                yield* shareFirstAccount(tablet);
                yield* settlePhones(cloud, phones);
                yield* expectSeen(partner, '_a', 1, 2);
            } else {
                yield* settlePhones(cloud, phones);
                yield* expectApart(cloud, phones);
                expect(cloud.find('_a', FAMILY_ZONE)).toBeUndefined();
            }

            yield* expectSwitched(cloud, [phone, tablet]);
        })
);

it.effect('an invitation that was not sent leaves no family, and a second one keeps what was chosen since', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openOldPhones(['a1', 'b1']);
        const [phone, partner] = phones;

        yield* settlePhones(cloud, phones);
        cloud.isInviteCancelled = true;
        yield* phone.act(service => service.invite());
        yield* phone.expectCount(`sync_zone_registry WHERE zone_label = 'household'`, 0);
        cloud.isInviteCancelled = false;
        yield* phone.act(service => service.invite());
        yield* phone.expectCount(`sync_zone_registry WHERE zone_label = 'household'`, 1);
        yield* shareFirstAccount(phone);
        yield* phone.act(service => service.invite());
        yield* accept(cloud, partner);
        yield* settlePhones(cloud, phones);
        yield* expectSeen(partner, '_a', 1, 2);
    })
);

it.effect('a former family is not cleaned up in the iCloud account of somebody else', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, partner } = yield* openFamily;

        cloud.isDeleteHeld = true;
        yield* phone.act(service => service.stopHouseholdSharing());
        cloud.isDeleteHeld = false;
        yield* phone.setNetwork({ userRecordName: '_z' });
        yield* phone.sync;
        expect(phone.store.state.isHouseholdCleanupPending).toBe(true);
        expect(cloud.find('_a', FAMILY_ZONE)).toBeDefined();
        phone.store.state = { ...phone.store.state, isHouseholdCleanupPending: false };
        expect((yield* Effect.exit(phone.ask(service => service.invite())))._tag).toBe('Failure');
        expect(cloud.find('_a', FAMILY_ZONE)?.members).toBeNull();
        phone.store.state = { ...phone.store.state, isHouseholdCleanupPending: true };
        yield* phone.setNetwork({ userRecordName: '_a' });
        yield* settlePhones(cloud, phones);
        expect(phone.store.state.isHouseholdCleanupPending).toBe(false);
        expect(cloud.find('_a', FAMILY_ZONE)).toBeUndefined();
        yield* expectSeen(partner, '_a', 0, 0);
    })
);

it.effect('an invitation is accepted only after the own former family is cleaned up', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone } = yield* openFamily;
        const other = cloud.ensure('_c', FAMILY_ZONE);

        cloud.isDeleteHeld = true;
        yield* phone.act(service => service.stopHouseholdSharing());
        other.members = new Set(['_c', '_a']);
        yield* phone.push({
            kind: CloudSyncEventKindEnum.SHARE_ACCEPTED,
            event: { zoneName: FAMILY_ZONE, ownerName: '_c', outcome: ICloudShareOutcome.ACCEPTED }
        });
        yield* phone.expectCount(`sync_zone_registry WHERE zone_label = 'household'`, 0);
        cloud.isDeleteHeld = false;
        yield* settlePhones(cloud, phones);
        expect(phone.store.state.isHouseholdCleanupPending).toBe(false);
        yield* phone.expectCount(`sync_zone_registry WHERE zone_label = 'household' AND owner_name = '_c'`, 1);
        expect([...other.records.keys()]).toEqual(['copy/_a/member']);
    })
);

it.effect('a membership that is gone from iCloud is written again, and publishing goes on', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, partner } = yield* openFamily;

        cloud.find('_a', FAMILY_ZONE)?.records.delete('copy/_a/member');
        yield* phone.edit(`UPDATE transactions SET comment = 'Lunch' WHERE external_id = 'a1-expense'`);
        yield* settlePhones(cloud, [phone]);
        yield* phone.sync;
        yield* phone.sync;
        expect(copiesOf(cloud, '_a')).toContain('copy/_a/member');
        yield* shareFirstAccount(phone);
        yield* settlePhones(cloud, phones);
        yield* partner.expectCount(`transactions WHERE sync_zone = '_a' AND comment = 'Lunch'`, 1);
    })
);

const addWaitingCopy = Effect.fnUntraced(function* (names: readonly string[]) {
    const { cloud, phones } = yield* openFamilyOf(names);
    const [owner, phone, tablet] = phones;
    const family = yield* addHiddenAccount(cloud, phones, phone);

    cloud.fullAccounts.add('_a');
    yield* tablet.bank('b1-expense-new', { seconds: 900 });
    yield* tablet.sync;

    const [paymentId] = yield* tablet.column<string>(`SELECT sync_id AS value FROM transactions WHERE external_id = 'b1-expense-new'`);

    yield* phone.sync;
    cloud.fullAccounts.clear();

    return { ...family, cloud, phones, owner, phone, tablet, paymentId };
});

it.effect('the end of an older sync does not count for a newer one', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet, paymentId, hide, listSaves } = yield* addWaitingCopy(['a1', 'b1', 'b2']);

        yield* tablet.startFetch;
        yield* hide(paymentId);
        yield* phone.sync;
        yield* tablet.startFetch;
        yield* tablet.settle;
        expect(listSaves(paymentId)).toEqual([]);
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, [phone, tablet]);
    })
);

it.effect('a phone reads its own zone again before it sends the next copies', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openFamilyOf(['a1', 'b1', 'b2']);
        const [, phone, tablet] = phones;
        const { hide, listSaves } = yield* addHiddenAccount(cloud, phones, phone);

        cloud.fullAccounts.add('_a');
        yield* Effect.forEach(Array.from({ length: 220 }), (_item, index) => tablet.bank(`b1-expense-${index}`, { seconds: 1000 + index }));
        yield* settlePhones(cloud, [tablet, phone]);
        cloud.fullAccounts.clear();
        yield* tablet.holdSends(true);
        yield* tablet.sync;

        const [lastId] = yield* tablet.column<string>(
            `SELECT MAX(sync_id) AS value FROM transactions WHERE sync_zone = 'personal' AND external_id LIKE 'b1-expense%'`
        );

        yield* hide(lastId);
        cloud.fullAccounts.add('_a');
        yield* phone.sync;
        cloud.fullAccounts.clear();
        yield* tablet.holdSends(false);
        yield* tablet.settle;
        expect(copiesOf(cloud, '_b').length).toBeGreaterThan(210);
        expect(listSaves(lastId)).toEqual([]);
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, [phone, tablet]);
    })
);

it.effect('an automatic fetch that brings a shared account before its payments publishes nothing old', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openFamilyOf(['a1', 'b1', 'b2']);
        const [, phone, tablet] = phones;
        const { accountId, paymentId, hide, listSaves } = yield* addHiddenAccount(cloud, phones, phone);

        yield* hide(paymentId);
        yield* phone.sync;
        cloud.hiddenNames.add(paymentId);
        yield* tablet.sync;
        yield* phone.share(accountId);
        yield* phone.sync;
        yield* tablet.automaticFetch;
        cloud.reveal();
        yield* tablet.settle;
        expect(listSaves(paymentId)).toEqual([]);
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, [phone, tablet]);
    })
);

it.effect('a family record that cannot be read does not hold back the own zone', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openFamilyOf(['a1', 'b1', 'b2']);
        const [, phone, tablet] = phones;
        const family = cloud.find('_a', FAMILY_ZONE);

        cloud.version += 1;
        family?.records.set('copy/_a/newer', { recordType: 'SyncDoc', schemaVersion: 99, fields: {}, version: cloud.version });
        yield* phone.startFetch;
        yield* phone.settle;
        yield* tablet.edit(`UPDATE transactions SET comment = 'Lunch' WHERE external_id = 'b1-expense'`);
        yield* tablet.sync;

        const before = phone.store.state;

        yield* phone.automaticFetch;
        yield* phone.settle;
        yield* phone.expectCount(`transactions WHERE sync_zone = 'personal' AND comment = 'Lunch'`, 1);
        expect(phone.store.state.stateSerialization).not.toBe(before.stateSerialization);
        expect(phone.store.state.sharedStateSerialization).toBe(before.sharedStateSerialization);
    })
);

const runOnce = (phone: CloudPhone, effect: Effect.Effect<unknown, unknown>) =>
    phone.setNetwork({
        afterLookup: Effect.andThen(phone.setNetwork({ afterLookup: Effect.void }), effect).pipe(Effect.orDie, Effect.asVoid)
    });

it.effect('copies stay here when the phone goes to the background while they are checked', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet, paymentId, hide, listSaves } = yield* addWaitingCopy(['a1', 'b1', 'b2']);

        yield* runOnce(tablet, Effect.all([tablet.goToBackground, hide(paymentId), phone.sync]));
        yield* tablet.sync;
        expect(listSaves(paymentId)).toEqual([]);
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, [phone, tablet]);
    })
);

it.effect.each([{ isMoved: true }, { isMoved: false }])(
    'an automatic fetch is followed by a complete read before copies leave: payment moved $isMoved',
    ({ isMoved }) =>
        Effect.gen(function* () {
            const { cloud, phones, phone, tablet, paymentId, hide, listSaves } = yield* addWaitingCopy(['a1', 'b1', 'b2']);

            yield* isMoved ? hide(paymentId) : Effect.void;
            cloud.fullAccounts.add('_a');
            yield* phone.sync;
            cloud.fullAccounts.clear();
            cloud.hiddenNames.add(paymentId);
            yield* tablet.automaticFetch;
            cloud.reveal();
            yield* tablet.settle;
            expect(listSaves(paymentId)).toHaveLength(isMoved ? 0 : 1);
            yield* settlePhones(cloud, phones);
            yield* isMoved ? expectSwitched(cloud, [phone, tablet]) : Effect.void;
        })
);

it.effect.each([{ isInviting: true }, { isInviting: false }])(
    'a family that another phone starts in the last moment is not deleted: inviting $isInviting',
    ({ isInviting }) =>
        Effect.gen(function* () {
            const { cloud, phone, tablet } = yield* openFamily;
            const share = Effect.sync(() => {
                const family = cloud.find('_a', FAMILY_ZONE);

                if (family !== undefined) {
                    family.members = new Set(['_a', '_b']);
                }
            });

            cloud.isDeleteHeld = true;
            yield* phone.act(service => service.stopHouseholdSharing());
            cloud.isDeleteHeld = false;

            const each = isInviting ? tablet : phone;

            yield* runOnce(each, share);
            yield* each.act(service => (isInviting ? service.invite() : service.discoverHousehold));
            expect(copiesOf(cloud, '_b').length).toBeGreaterThan(1);
            expect(cloud.find('_a', FAMILY_ZONE)?.members?.has('_b')).toBe(true);
            yield* each.expectCount(`sync_zone_registry WHERE zone_label = 'household'`, 1);
        })
);

it.effect('stopping the family in the iCloud account of somebody else fails and changes nothing', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, partner } = yield* openFamily;

        yield* phone.setNetwork({ userRecordName: '_z' });
        expect((yield* Effect.exit(phone.ask(service => service.stopHouseholdSharing())))._tag).toBe('Failure');
        expect(phone.store.state.isHouseholdCleanupPending).toBe(false);
        yield* expectSeen(phone, '_b', 1, 2);
        yield* phone.setNetwork({ userRecordName: '_a' });
        yield* settlePhones(cloud, phones);
        yield* expectSeen(phone, '_b', 1, 2);
        yield* expectSeen(partner, '_a', 1, 2);
    })
);

it.effect('a new family that arrived while the former one waited for its clean-up is read completely', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, tablet, partner } = yield* openFamily;

        cloud.isDeleteHeld = true;
        yield* phone.act(service => service.stopHouseholdSharing());
        cloud.isDeleteHeld = false;
        yield* tablet.act(service => service.invite());
        yield* settlePhones(cloud, [tablet, partner]);
        yield* accept(cloud, partner);
        yield* settlePhones(cloud, [partner]);
        yield* shareFirstAccount(partner);
        yield* settlePhones(cloud, [partner, tablet]);
        yield* expectSeen(tablet, '_b', 1, 2);
        yield* phone.automaticFetch;
        yield* phone.settle;
        expect(phone.store.state.isHouseholdCleanupPending).toBe(true);
        yield* settlePhones(cloud, phones);
        yield* phone.sync;
        yield* phone.sync;
        expect(phone.store.state.isHouseholdCleanupPending).toBe(false);
        yield* expectSeen(phone, '_b', 1, 2);
        yield* expectSwitched(cloud, [phone, tablet]);
    })
);

it.effect('the late news that the former family zone was deleted does not end the new family', () =>
    Effect.gen(function* () {
        const { cloud, phones, phone, partner } = yield* openFamily;

        yield* phone.act(service => service.stopHouseholdSharing());
        yield* phone.act(service => service.invite());
        yield* shareFirstAccount(phone);
        yield* phone.push({
            kind: CloudSyncEventKindEnum.ZONE_CHANGE,
            event: {
                scope: ICloudSyncScope.PRIVATE,
                modified: [],
                deleted: [{ zoneName: FAMILY_ZONE, ownerName: '__defaultOwner__', reason: ICloudZoneChangeReason.DELETED }]
            }
        });
        yield* phone.expectCount(`sync_zone_registry WHERE zone_label = 'household'`, 1);
        yield* settlePhones(cloud, phones);
        yield* accept(cloud, partner);
        yield* settlePhones(cloud, phones);
        yield* expectSeen(partner, '_a', 1, 2);
    })
);

it.effect.each([{ recordName: 'sharing' }, { recordName: 'copy/_a/member' }])(
    'copies stay here while a newer app version wrote $recordName',
    ({ recordName }) =>
        Effect.gen(function* () {
            const { cloud, phones, phone } = yield* openFamily;
            const { sharedPaymentId, listSaves } = yield* addHiddenAccount(cloud, phones, phone);
            const zoneName = recordName === 'sharing' ? yield* phone.zoneLabel : FAMILY_ZONE;
            const records = cloud.find('_a', zoneName)?.records;
            const record = records?.get(recordName);
            const saves = listSaves(sharedPaymentId);

            expect(record).toBeDefined();

            if (record !== undefined) {
                records?.set(recordName, { ...record, schemaVersion: 99 });
            }

            yield* phone.edit(`UPDATE transactions SET comment = 'Lunch' WHERE sync_id = '${sharedPaymentId}'`);
            yield* phone.sync;
            yield* phone.sync;
            expect(listSaves(sharedPaymentId)).toEqual(saves);
            expect(phone.statuses.at(-1)?.status).toBe(CloudSyncStatusEnum.UPDATE_REQUIRED);
            expect(phone.failures).toEqual([]);
        })
);

it.effect('an account that another phone shared is published only after the own zone was read again', () =>
    Effect.gen(function* () {
        const { cloud, phones } = yield* openFamilyOf(['a1', 'b1', 'b2']);
        const [, phone, tablet] = phones;
        const { accountId, paymentId, hide, listSaves } = yield* addHiddenAccount(cloud, phones, phone);

        yield* tablet.setNetwork({ isReadFailing: true });
        yield* tablet.edit(`UPDATE transactions SET comment = 'Lunch' WHERE external_id = 'b1-expense'`);
        yield* tablet.sync;
        yield* tablet.setNetwork({ isReadFailing: false });
        cloud.fullAccounts.add('_a');
        yield* hide(paymentId);
        yield* phone.share(accountId);
        yield* phone.sync;
        cloud.fullAccounts.clear();
        yield* tablet.act(service => service.drain);
        yield* tablet.act(service => service.drain);
        expect(listSaves(paymentId)).toEqual([]);
        yield* settlePhones(cloud, phones);
        yield* expectSwitched(cloud, [phone, tablet]);
    })
);
