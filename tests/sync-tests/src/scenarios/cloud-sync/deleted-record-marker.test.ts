import { makeTestDbLayer } from '@budgie-at/test-kit';
import { SyncOutboxRepository } from '@budgie/cloud-sync';
import { Db, HOUSEHOLD_SYNC_ZONE, PERSONAL_SYNC_ZONE, SyncResetRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { startWith } from '../../harness/cloud/merge-devices';

const MARKER = `sync_record WHERE sync_id = 'mono-new' AND record_type = 'Deleted' AND payload IS NULL AND system_fields IS NULL`;
const RECORD = `sync_record WHERE sync_id = 'mono-new' AND record_type = 'Account' AND payload IS NOT NULL AND system_fields IS NOT NULL`;

const deletedOnBoth = startWith(device => [device.openAccount('mono-new')]).pipe(
    Effect.tap(({ phone, tablet, both }) =>
        Effect.gen(function* () {
            yield* tablet.deleteAccount('mono-new');
            yield* tablet.push;
            yield* phone.pull();
            yield* both(device => device.expectCount(MARKER, 1));
        })
    )
);

describe('cloud-sync/the marker of a deleted record', () => {
    it.layer(makeTestDbLayer(null), { excludeTestServices: true })('marker', it => {
        it.effect('is replaced when the id comes back, on the sender and the receiver', () =>
            Effect.gen(function* () {
                const { phone, both, exchanged } = yield* deletedOnBoth;

                yield* phone.openAccount('mono-new');
                yield* exchanged();
                yield* both(device => device.expectCount(RECORD, 1));
                yield* both(device => device.expectCount(`accounts WHERE sync_id = 'mono-new'`, 1));
            })
        );

        it.effect('does not count as uploaded and is gone after a reset', () =>
            Effect.gen(function* () {
                const { phone } = yield* deletedOnBoth;
                const queued = `sync_outbox WHERE sync_id = 'mono-new' AND operation = 'SAVE'`;

                yield* phone.openAccount('mono-new');
                yield* phone.run('DELETE FROM sync_outbox');
                yield* Effect.flatMap(SyncOutboxRepository, outbox => outbox.enqueueUnrecorded(PERSONAL_SYNC_ZONE)).pipe(
                    Effect.provide(SyncOutboxRepository.layer),
                    Effect.provideService(Db, phone.database)
                );
                yield* phone.expectCount(queued, 1);
                yield* Effect.flatMap(SyncResetRepository, reset => reset.clearSyncState()).pipe(
                    Effect.provide(SyncResetRepository.layer),
                    Effect.provideService(Db, phone.database)
                );
                yield* phone.expectCount('sync_record', 0);
                expect(yield* phone.push).toBe(0);
            })
        );

        it.effect.each([
            { twin: 'archived', archived: `UPDATE transaction_entries SET deleted_at = 1`, saves: 1 },
            { twin: 'emptied', archived: `DELETE FROM transaction_entries`, saves: 0 }
        ])('keeps the save of a transaction with a live row in the other zone only when it is not empty: $twin', ({ archived, saves }) =>
            Effect.gen(function* () {
                const { phone } = yield* startWith(device => [device.bank('tx-expense'), device.bank('tx-income')]);
                const id = `(SELECT id FROM transactions WHERE external_id = 'tx-expense')`;

                yield* phone.run(`${archived} WHERE transaction_id = ${id}`);
                yield* phone.run(`UPDATE transactions SET deleted_at = 1 WHERE id = ${id}`);
                yield* phone.run(
                    `UPDATE account_balances SET amount = 0 WHERE account_id = (SELECT id FROM accounts WHERE external_id = 'mono-from')`
                );
                yield* phone.run(
                    `UPDATE transactions SET sync_zone = '${HOUSEHOLD_SYNC_ZONE}', sync_id = (SELECT sync_id FROM transactions WHERE id = ${id})
                        WHERE external_id = 'tx-income'`
                );
                yield* phone.run('DELETE FROM sync_outbox');
                yield* phone.run(
                    `INSERT INTO sync_outbox (sync_zone, sync_id, record_type)
                        SELECT sync_zone, sync_id, 'Transaction' FROM transactions WHERE id = ${id}`
                );
                yield* Effect.flatMap(SyncOutboxRepository, outbox => outbox.removeSavesOfLeftovers).pipe(
                    Effect.provide(SyncOutboxRepository.layer),
                    Effect.provideService(Db, phone.database)
                );
                yield* phone.expectCount(`sync_outbox WHERE operation = 'SAVE'`, saves);
            })
        );
    });
});
