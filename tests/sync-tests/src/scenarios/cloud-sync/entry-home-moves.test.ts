import { makeTestDbLayer, TestSeedService } from '@budgie-at/test-kit';
import { HOUSEHOLD_SYNC_ZONE, SyncZoneRoleEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { countRows, expectLedgers, pullHousehold, readOutboxRows, shareAccount, startHousehold, testDb, uploadDevice } from '../../harness';
import { PAIRED, startWith } from '../../harness/cloud/merge-devices';
import { editsOf, readsOf } from '../../harness/cloud/merge-edits';

const seedMergedTransfer = Effect.gen(function* () {
    const seed = new TestSeedService(testDb);
    const joint = yield* seed.account({ title: 'Joint', externalId: 'mono-from' });
    const savings = yield* seed.account({ title: 'Savings', externalId: 'mono-to' });
    const device = editsOf(testDb);

    yield* device.bank('tx-expense', { mcc: '4829' });
    yield* device.bank('tx-income', { mcc: '4829' });
    yield* device.merge;

    return { joint, savings };
});

describe('cloud-sync/moving a merged transaction between zones', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('moves', it => {
        it.effect('queues the move without the parent, so it is not read as an edit or an undo', () =>
            Effect.gen(function* () {
                const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.PARTICIPANT);
                const { joint, savings } = yield* seedMergedTransfer;

                yield* uploadDevice(testDb, clouds);
                yield* shareAccount(testDb, joint.id);
                yield* uploadDevice(testDb, clouds);
                yield* shareAccount(testDb, savings.id);
                const queued = yield* readOutboxRows(testDb);

                expect(queued.some(({ recordType, operation }) => recordType === 'Transaction' && operation === 'DELETE')).toBe(true);
                expect(queued.filter(({ changedColumns }) => changedColumns.includes('consolidation_parent'))).toEqual([]);

                yield* uploadDevice(testDb, clouds);
                yield* pullHousehold(testDb, clouds, 'device-a');
                yield* pullHousehold(deviceB, clouds, 'device-b');

                yield* readsOf(testDb).expectState(PAIRED);
                expect(yield* countRows(testDb, 'transactions WHERE sync_zone = ?', [HOUSEHOLD_SYNC_ZONE])).toBeGreaterThan(0);
                yield* expectLedgers(testDb, deviceB);
            })
        );

        it.effect('recalculates the old account when a merge that arrives late moves its transaction to another account', () =>
            Effect.gen(function* () {
                const { phone, tablet } = yield* startWith(device => [
                    device.openAccount('mono-old'),
                    device.bank('tx-expense', { mcc: '4829' }),
                    device.reissue('mono-from', 'mono-old'),
                    device.bank('tx-income', { mcc: '4829', seconds: 5 })
                ]);

                yield* phone.merge;
                yield* phone.push;
                yield* tablet.startWithoutTransactions;
                yield* tablet.receive('tx-expense', 'TRANSFER_PAIR');
                yield* phone.reissue('mono-old', 'mono-from');
                yield* phone.push;
                yield* tablet.receive('tx-income', 'TRANSFER_PAIR');
                yield* tablet.receive('tx-expense');
                yield* tablet.expectState(PAIRED);
            })
        );
    });
});
