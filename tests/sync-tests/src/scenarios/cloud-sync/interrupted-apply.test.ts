import { makeTestDbLayer, TestSeedService } from '@budgie-at/test-kit';
import { HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, SyncZoneRoleEnum } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import {
    OPERATED_AT,
    pullWithAutomation,
    pullZones,
    queryRows,
    refreshAllBalances,
    shareAndUpload,
    shareDevices,
    startHousehold,
    testDb,
    uploadDevice
} from '../../harness';
import { captureMerged, PAIRED, pair, SEPARATE } from '../../harness/cloud/merge-devices';
import { AMOUNT } from '../../harness/cloud/merge-edits';

import type { ShareCloudsInterface } from '../../harness/cloud/share-harness';
import type { DB } from '@budgie/contracts';

const recordDataWrites = (database: DB) =>
    Effect.gen(function* () {
        const tables = yield* queryRows<{ readonly name: string }>(
            database,
            `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite%' AND name <> 'sync_apply_state'`
        );

        yield* database.$client.unsafe(`CREATE TEMP TABLE writes (name TEXT)`);

        for (const { name } of tables) {
            for (const operation of ['INSERT', 'UPDATE', 'DELETE']) {
                yield* database.$client.unsafe(
                    `CREATE TEMP TRIGGER write_${name}_${operation} AFTER ${operation} ON "${name}" BEGIN INSERT INTO writes VALUES ('${name}'); END`
                );
            }
        }
    });

const startSharedTransfer = (memberRole: SyncZoneRoleEnum) =>
    Effect.gen(function* () {
        const { deviceB, clouds } = yield* startHousehold(memberRole);
        const seed = new TestSeedService(testDb);
        const joint = yield* seed.account({ title: 'Joint' });
        const savings = yield* seed.account({ title: 'Savings' });

        yield* seed.directTransfer({
            exchangeRate: 1,
            operatedAt: OPERATED_AT,
            sourceAccountId: joint.id,
            sourceAmount: AMOUNT,
            sourceEntryExchangeRate: 1,
            targetAccountId: savings.id,
            targetAmount: AMOUNT,
            toIban: null,
            title: 'Top up savings'
        });
        yield* refreshAllBalances(testDb);
        yield* uploadDevice(testDb, clouds);
        yield* shareAndUpload(testDb, clouds, joint.id);

        return { deviceB, clouds };
    });

const replayOnDevice = (database: DB, clouds: ShareCloudsInterface, zones: readonly string[], replayId: string) =>
    Effect.gen(function* () {
        const pullAll = (deviceId: string) =>
            Effect.forEach(zones, zone =>
                pullZones(database, zone === PERSONAL_SYNC_ZONE ? clouds.personal : clouds.household, deviceId, [zone])
            );

        yield* pullAll('first-pull');

        const results = (yield* pullAll(replayId)).flat();

        return {
            syncIds: [...new Set(results.flatMap(({ replayedSyncIds }) => replayedSyncIds))],
            accounts: new Set(results.flatMap(({ replayedAccountIds }) => replayedAccountIds)).size
        };
    });

describe('cloud-sync/interrupted apply', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('the app stops between applying and automating', it => {
        it.effect('#2430 leaves replayed records unmerged with correct balances for a later run to merge', () =>
            Effect.gen(function* () {
                const { tablet, cloud } = yield* pair;

                yield* tablet.expectState(SEPARATE);
                yield* pullWithAutomation(tablet.database, cloud, 'device-b-replay');
                yield* tablet.expectState(SEPARATE);
                yield* tablet.matchesLedger;
                yield* tablet.merge;
                yield* tablet.expectState(PAIRED);
                yield* tablet.matchesLedger;
            })
        );

        it.effect('#2430 writes no rows when replayed records leave nothing to do', () =>
            Effect.gen(function* () {
                const { tablet, cloud, settle } = yield* captureMerged;

                yield* settle;
                yield* pullWithAutomation(tablet.database, cloud, 'device-b-first-replay');
                yield* recordDataWrites(tablet.database);
                yield* pullWithAutomation(tablet.database, cloud, 'device-b-replay');
                yield* tablet.expectCount('writes', 0);
                yield* tablet.expectState({ links: ['Coffee Shop > bank-0'] });
            })
        );
    });

    shareDevices('a split transfer', it => {
        it.effect.each([SyncZoneRoleEnum.OWNER, SyncZoneRoleEnum.PARTICIPANT])(
            '#2430 finds the rows of a replayed split transfer for a %s',
            memberRole =>
                Effect.gen(function* () {
                    const { deviceB, clouds } = yield* startSharedTransfer(memberRole);
                    const zones = memberRole === SyncZoneRoleEnum.OWNER ? [PERSONAL_SYNC_ZONE, HOUSEHOLD_SYNC_ZONE] : [HOUSEHOLD_SYNC_ZONE];
                    const replayed = yield* replayOnDevice(deviceB, clouds, zones, 'replay');
                    const [{ syncId }] = yield* queryRows<{ readonly syncId: string }>(
                        deviceB,
                        `SELECT sync_id AS syncId FROM transactions`
                    );
                    const isOwner = memberRole === SyncZoneRoleEnum.OWNER;

                    expect(replayed).toEqual({ syncIds: [syncId], accounts: isOwner ? 2 : 1 });

                    yield* recordDataWrites(deviceB);
                    yield* replayOnDevice(deviceB, clouds, zones, 'replay-again');

                    expect(yield* queryRows(deviceB, `SELECT DISTINCT name FROM writes`)).toEqual(isOwner ? [{ name: 'sync_record' }] : []);
                    expect(yield* queryRows(deviceB, `SELECT sync_id FROM sync_outbox`)).toEqual([]);
                })
        );
    });
});
