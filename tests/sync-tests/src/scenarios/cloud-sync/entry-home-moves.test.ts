import { makeTestDbLayer, TestSeedService } from '@budgie-at/test-kit';
import { HOUSEHOLD_SYNC_ZONE, SyncZoneRoleEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    ABSORBED,
    AMOUNT,
    countRows,
    expectLedgers,
    LIVE_PAIRS,
    pullHousehold,
    queryRows,
    readOutboxRows,
    reapplyAll,
    refreshAllBalances,
    shareAccount,
    startHousehold,
    testDb,
    uploadDevice
} from '../../harness';

const seedMergedTransfer = Effect.gen(function* () {
    const seed = new TestSeedService(testDb);
    const joint = yield* seed.account({ title: 'Joint' });
    const savings = yield* seed.account({ title: 'Savings' });
    const [{ id: mccCategoryId }] = yield* queryRows<{ readonly id: number }>(testDb, `SELECT id FROM mcc_categories WHERE mcc = '4829'`);
    const operatedAt = new Date('2026-10-06T10:00:00Z');

    yield* seed.bankPairExpense({ externalId: 'tx-expense', operatedAt }, { accountId: joint.id, amount: AMOUNT, mccCategoryId });
    yield* seed.bankPairIncome({ externalId: 'tx-income', operatedAt }, { accountId: savings.id, amount: AMOUNT, mccCategoryId });
    yield* reapplyAll(testDb);
    yield* refreshAllBalances(testDb);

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

                expect(yield* countRows(testDb, LIVE_PAIRS)).toBe(1);
                expect(yield* countRows(testDb, ABSORBED)).toBe(2);
                expect(yield* countRows(testDb, 'transactions WHERE sync_zone = ?', [HOUSEHOLD_SYNC_ZONE])).toBeGreaterThan(0);
                yield* expectLedgers(testDb, deviceB);
            })
        );
    });
});
