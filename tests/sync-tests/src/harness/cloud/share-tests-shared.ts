import { assertStoredBalancesMatchLedger, makeTestDbLayer } from '@budgie-at/test-kit';
import { HouseholdShareService } from '@budgie/cloud-sync';
import { HOUSEHOLD_SYNC_ZONE, Db, SyncZoneRoleEnum } from '@budgie/contracts';
import { expect, it } from '@effect/vitest';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { testDb } from '../scenario/test-db';

import { makeShareClouds } from './cloud-fixtures';
import { editsOf, readsOf } from './merge-edits';
import { onShareDevice, prepareDevice, prepareHousehold, pullZones, queryRows, uploadDevice } from './share-harness';

import type { ShareCloudsInterface } from './share-harness';
import type { DB } from '@budgie/contracts';

const layerShareDevices = () => it.layer(makeTestDbLayer(null), { excludeTestServices: true });

export const shareDevices = layerShareDevices();

export const startHousehold = (memberRole: SyncZoneRoleEnum) =>
    Effect.gen(function* () {
        const deviceB = yield* Db;
        const clouds = makeShareClouds();

        yield* prepareHousehold(deviceB, memberRole);

        return { deviceB, clouds };
    });

export const startHouseholdWithMember = Effect.gen(function* () {
    const { deviceB, clouds } = yield* startHousehold(SyncZoneRoleEnum.OWNER);
    const memberDb = Context.get(yield* Layer.build(makeTestDbLayer(null)), Db);
    const [phone, tablet, member] = [testDb, deviceB, memberDb].map(database => ({ ...editsOf(database), ...readsOf(database) }));

    yield* prepareDevice(memberDb, SyncZoneRoleEnum.PARTICIPANT);

    return { deviceB, clouds, memberDb, phone, tablet, member };
});

export const shareAccount = (database: DB, accountId: number) =>
    onShareDevice(
        database,
        Effect.flatMap(HouseholdShareService, service => service.shareAccount(accountId))
    );

export const shareAndUpload = (database: DB, clouds: ShareCloudsInterface, accountId: number) =>
    Effect.andThen(shareAccount(database, accountId), uploadDevice(database, clouds));

export const pullHousehold = (
    database: DB,
    clouds: ShareCloudsInterface,
    deviceId: string,
    options: Parameters<typeof pullZones>[4] = {}
) => pullZones(database, clouds.household, deviceId, [HOUSEHOLD_SYNC_ZONE], options);

export const expectNoRejections = (results: readonly { readonly rejected: readonly unknown[] }[]) => {
    expect(results.flatMap(result => result.rejected)).toEqual([]);
};

export const expectLedgers = (...databases: readonly DB[]) =>
    Effect.forEach(databases, database => assertStoredBalancesMatchLedger(database), { discard: true });

export const expectTitleZones = (database: DB, table: string, expected: readonly (readonly [string, string])[]) =>
    Effect.gen(function* () {
        const rows = yield* queryRows(database, `SELECT title, sync_zone FROM ${table} ORDER BY title`);

        expect(rows).toEqual(expected.map(([title, zone]) => ({ title, sync_zone: zone })));
    });
