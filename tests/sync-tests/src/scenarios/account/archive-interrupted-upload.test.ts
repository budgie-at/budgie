import { DatabaseSync } from 'node:sqlite';

import { makeTestDbLayer } from '@budgie-at/test-kit';
import { SyncUploadService } from '@budgie/cloud-sync';
import { PERSONAL_SYNC_ZONE, SyncRecordTypeEnum } from '@budgie/contracts';
import { describe, expect, it, vi } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { matchZoneLineage, runSyncService, savedFrom, sentEvent } from '../../harness';
import { onDevice, readOutboxRows } from '../../harness/cloud/apply-harness';
import { separate, startWith } from '../../harness/cloud/merge-devices';
import { AMOUNT } from '../../harness/cloud/merge-edits';

const amounts = Array.from({ length: 27 }, (_, index) => (index + 1) * AMOUNT);
const total = amounts.reduce((sum, amount) => sum + amount, 0);
const transfers = (values: readonly number[]) =>
    startWith(device =>
        values.flatMap((amount, index) => [
            device.bank(`tx-expense-${index}`, { amount, mcc: '4829', seconds: index * 3600 }),
            device.bank(`tx-income-${index}`, { amount, mcc: '4829', seconds: index * 3600 + 5 })
        ])
    );

describe('account/archive interrupted upload', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('lost acknowledgement', it => {
        it.effect('retries a lost merge deletion across the first 200 uploads after restart', () =>
            Effect.gen(function* () {
                const payments = Array.from({ length: 70 }, (_, index) => (index + 1) * AMOUNT);
                const balance = payments.reduce((sum, amount) => sum + amount, 0);
                const { phone, tablet, cloud, exchanged } = yield* transfers(payments);
                cloud.isStrict = true;
                yield* phone.consolidate;
                expect((yield* phone.state).merges).toHaveLength(payments.length);
                yield* phone.push;
                yield* tablet.pull();
                const pending = onDevice(
                    phone.database,
                    Effect.flatMap(SyncUploadService, service => service.pending(200, new Set(), [PERSONAL_SYNC_ZONE], null))
                );

                yield* runSyncService((context, service) =>
                    Effect.gen(function* () {
                        const { savedBatches, deletedBatches } = context.transport.calls;
                        yield* matchZoneLineage(context);
                        yield* service.reconfigure;
                        yield* service.handleSentChanges(sentEvent({ savedRecords: savedFrom(savedBatches.flat(), 'heartbeat') }));
                        yield* phone.archive('mono-from');
                        const first = yield* pending;
                        expect(first.rejections).toEqual([]);
                        yield* service.drain;
                        const saves = savedBatches.at(-1) ?? [];
                        const [deletions] = deletedBatches;
                        expect(saves.length + deletions.length).toBe(200);
                        expect(saves.map(record => record.recordName)).toEqual(first.saves.map(save => save.syncId));
                        expect(deletions.map(record => record.recordName)).toEqual(first.deletions.map(deletion => deletion.syncId));
                        const savedRecords = saves.flatMap((save, index) => savedFrom([save], cloud.upload(first.saves[index].records)[0]));
                        for (const deletion of first.deletions) {
                            cloud.remove(SyncRecordTypeEnum.TRANSACTION, PERSONAL_SYNC_ZONE, deletion.syncId);
                        }
                        yield* service.handleSentChanges(sentEvent({ savedRecords, deletedRecords: deletions.slice(1) }));
                        yield* tablet.pull({ order: 'reverse', isDuplicated: true });
                        yield* tablet.matchesLedger;
                        yield* service.stopEngine;
                        const remaining = yield* pending;
                        expect(remaining.deletions[0].syncId).toBe(deletions[0].recordName);
                        expect(remaining.deletions.length + remaining.saves.length).toBe(12);
                        yield* service.reconfigure;
                        expect(deletedBatches.at(-1)?.map(record => record.recordName)).toEqual(
                            remaining.deletions.map(deletion => deletion.syncId)
                        );
                    })
                );
                yield* phone.push;
                yield* tablet.pull({ order: 'shuffled', isDuplicated: true });
                yield* tablet.restore('mono-from');
                yield* exchanged(separate([-balance, balance]));
            })
        );

        it.effect.each([true, false])('retries and restores both sides after duplicate delivery, merges already uploaded = %s', uploaded =>
            Effect.gen(function* () {
                const { phone, tablet, cloud, exchange, exchanged } = yield* transfers(amounts);
                cloud.isStrict = true;
                const delivery = { chunkSize: 1, isDuplicated: true };
                yield* phone.consolidate;
                expect((yield* phone.state).merges).toHaveLength(amounts.length);
                if (uploaded) {
                    yield* phone.push;
                    yield* tablet.pull(delivery);
                }

                const statements = vi.spyOn(DatabaseSync.prototype, 'prepare');
                const statementCount = yield* phone.archive('mono-from').pipe(
                    Effect.map(() => statements.mock.calls.length),
                    Effect.ensuring(Effect.sync(() => void statements.mockRestore()))
                );
                expect(statementCount).toBeLessThan(6 * amounts.length);
                const pending = yield* onDevice(
                    phone.database,
                    Effect.flatMap(SyncUploadService, service => service.pending(10_000, new Set(), [PERSONAL_SYNC_ZONE], null))
                );
                const before = yield* readOutboxRows(phone.database);
                expect(pending.rejections).toEqual([]);
                expect(pending.deletions).toHaveLength(amounts.length);
                const transactions = pending.saves.filter(save => save.records[0].recordType === SyncRecordTypeEnum.TRANSACTION);
                expect(transactions.length).toBeGreaterThan(1);

                yield* Effect.sync(() => cloud.upload(transactions[0].records));
                yield* tablet.pull(delivery);
                expect(yield* readOutboxRows(phone.database)).toEqual(before);
                yield* phone.matchesLedger;
                yield* tablet.matchesLedger;

                yield* phone.push;
                yield* tablet.pull(delivery);
                yield* exchange;
                yield* tablet.restore('mono-from');
                yield* exchanged(separate([-total, total]), delivery);
            })
        );
    });
});
