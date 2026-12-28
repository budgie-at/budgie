import { DatabaseSync } from 'node:sqlite';

import { makeTestDbLayer } from '@budgie-at/test-kit';
import { SyncUploadService } from '@budgie/cloud-sync';
import { PERSONAL_SYNC_ZONE, SyncRecordTypeEnum } from '@budgie/contracts';
import { describe, expect, it, vi } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { onDevice, readOutboxRows } from '../../harness/cloud/apply-harness';
import { separate, startWith } from '../../harness/cloud/merge-devices';
import { AMOUNT } from '../../harness/cloud/merge-edits';

const amounts = Array.from({ length: 27 }, (_, index) => (index + 1) * AMOUNT);
const total = amounts.reduce((sum, amount) => sum + amount, 0);
const transfers = startWith(device =>
    amounts.flatMap((amount, index) => [
        device.bank(`tx-expense-${index}`, { amount, mcc: '4829', seconds: index * 3600 }),
        device.bank(`tx-income-${index}`, { amount, mcc: '4829', seconds: index * 3600 + 5 })
    ])
);

describe('account/archive interrupted upload', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('lost acknowledgement', it => {
        it.effect.each([true, false])('retries and restores both sides after duplicate delivery, merges already uploaded = %s', uploaded =>
            Effect.gen(function* () {
                const { phone, tablet, cloud, exchange, exchanged } = yield* transfers;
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
