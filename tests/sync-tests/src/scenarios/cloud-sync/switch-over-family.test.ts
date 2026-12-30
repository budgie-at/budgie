import { CloudSyncEventKindEnum, ICloudShareOutcome } from '@budgie/cloud-sync';
import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { expectSwitched, openOldPhones, settlePhones } from '../../harness/cloud/cloud-phones';
import { LIVE } from '../../harness/cloud/own-program-checks';

import type { CloudPhone } from '../../harness/cloud/cloud-phones';
import type { FakeICloud } from '../../harness/cloud/fake-icloud';

const FAMILY_ZONE = 'household-v3';

const accept = Effect.fnUntraced(function* (cloud: FakeICloud, partner: CloudPhone) {
    cloud.find('_a', FAMILY_ZONE)?.members?.add(partner.person);
    yield* partner.push({
        kind: CloudSyncEventKindEnum.SHARE_ACCEPTED,
        event: { zoneName: FAMILY_ZONE, ownerName: '_a', outcome: ICloudShareOutcome.ACCEPTED }
    });
});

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

const openFamily = Effect.gen(function* () {
    const { cloud, phones } = yield* openOldPhones(['a1', 'a2', 'b1']);
    const [phone, tablet, partner] = phones;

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

    return { cloud, phones, phone, tablet, partner };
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
