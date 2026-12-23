import { makeTestDbLayer } from '@budgie-at/test-kit';
import { SyncOutboxRepository } from '@budgie/cloud-sync';
import { Db, PERSONAL_SYNC_ZONE, SyncResetRepository } from '@budgie/contracts';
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
    });
});
