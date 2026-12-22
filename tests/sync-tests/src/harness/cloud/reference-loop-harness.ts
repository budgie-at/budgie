import { TestSeedService } from '@budgie-at/test-kit';
import { SyncApplyService } from '@budgie/cloud-sync';
import { ExternalSourceEnum } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { testDb } from '../scenario/test-db';

import { onDevice, refreshAllBalances, pushDevice } from './apply-harness';
import { bootstrapMonoDevices, firstAccountIdOf } from './automation-harness';
import { OPERATED_AT } from './cloud-fixtures';
import { queryRows } from './share-harness';

import type { SyncApplyBatchInterface } from '@budgie/cloud-sync';
import type { DB } from '@budgie/contracts';

const decodeEnvelope = Schema.decodeUnknownSync(
    Schema.Struct({ zone: Schema.String, recordName: Schema.String, recordType: Schema.String })
);

export const applyOnDevice = (database: DB, batch: SyncApplyBatchInterface) =>
    onDevice(
        database,
        Effect.flatMap(SyncApplyService, service => service.apply(batch))
    );

export const holdAsAwaitingTransactions = (database: DB, { records }: SyncApplyBatchInterface) =>
    Effect.forEach(records, ({ record, systemFields }) => {
        const { zone, recordName, recordType } = decodeEnvelope(record);

        return database.$client.unsafe(
            `INSERT INTO sync_pending (sync_zone, sync_id, record_type, missing_record_type, missing_sync_id, system_fields, payload)
            VALUES (?, ?, ?, 'transactions', ?, ?, ?)`,
            [zone, recordName, recordType, recordName, systemFields, JSON.stringify(record)]
        );
    });

export const countLikeScans = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
        const original = testDb.$client.unsafe;
        let scans = 0;
        const counting: typeof original = <Row extends object>(statement: string, params?: ReadonlyArray<unknown>) => {
            scans += statement.includes(' LIKE ') ? 1 : 0;

            return original<Row>(statement, params);
        };

        Object.assign(testDb.$client, { unsafe: counting });
        yield* effect.pipe(Effect.ensuring(Effect.sync(() => Object.assign(testDb.$client, { unsafe: original }))));

        return scans;
    });

export const pushExpensesAwaitingAParent = (count: number) =>
    Effect.gen(function* () {
        const { deviceB, cloud, seedB } = yield* bootstrapMonoDevices;
        const accountId = yield* firstAccountIdOf(deviceB);
        const expense = (externalId: string) => seedB.bankPairExpense({ externalId, operatedAt: OPERATED_AT }, { accountId, amount: 1 });
        const parent = yield* new TestSeedService(deviceB).manualExpense({
            accountId,
            amount: 1,
            operatedAt: OPERATED_AT,
            title: 'parent',
            externalSource: ExternalSourceEnum.APPLE_PAY_AUTOMATION
        });
        const link = deviceB.$client.unsafe(`UPDATE transactions SET consolidation_parent_transaction_id = ? WHERE id <> ?`, [
            parent.id,
            parent.id
        ]);

        for (let index = 0; index < count; index += 1) {
            yield* expense(`waiting-${index}`);
        }

        yield* link;
        yield* refreshAllBalances(deviceB);
        yield* pushDevice(deviceB, cloud);

        const [{ syncId: parentSyncId }] = yield* queryRows<{ readonly syncId: string }>(
            deviceB,
            `SELECT sync_id AS syncId FROM transactions WHERE id = ?`,
            [parent.id]
        );
        const withoutParent = (batch: SyncApplyBatchInterface): SyncApplyBatchInterface => ({
            ...batch,
            records: batch.records.filter(({ record }) => !JSON.stringify(record).includes(`"recordName":"${parentSyncId}"`))
        });
        const pullNext = Effect.sync(() => withoutParent(cloud.pull('device-a')[0]));
        const waiting = yield* pullNext;

        yield* seedB.tag('unrelated');
        yield* pushDevice(deviceB, cloud);

        const unrelated = yield* pullNext;

        yield* expense('waiting-more');
        yield* link;
        yield* refreshAllBalances(deviceB);
        yield* pushDevice(deviceB, cloud);

        return { waiting, unrelated, more: yield* pullNext };
    });
