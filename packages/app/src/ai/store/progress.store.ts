import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Semaphore from 'effect/Semaphore';

import { appAtomRegistry } from '../../@generic/constant/app-atom-registry.constant';
import { ProgressSnapshotInterface } from '../interface/progress-snapshot.interface';

import type { Db, DbError } from '@budgie/contracts';
import type * as Atom from 'effect/reactivity/Atom';

export class ProgressStore {
    private static readonly FULL_PERCENT = 100;

    readonly refresh = Effect.fn('ProgressStore.refresh')(
        function* (this: ProgressStore) {
            const now = yield* Clock.currentTimeMillis;

            if (now - this.lastRefreshAt < this.throttleMs) {
                return;
            }
            yield* this.updateProgress(now);
        },
        effect => this.lock.withPermit(Effect.ignore(effect))
    );

    readonly refreshPending = Effect.fn('ProgressStore.refreshPending')(
        function* (this: ProgressStore) {
            const now = yield* Clock.currentTimeMillis;

            return yield* this.updateProgress(now);
        },
        effect => this.lock.withPermit(effect)
    );

    private readonly lock = Semaphore.makeUnsafe(1);
    private lastRefreshAt = 0;

    private readonly updateProgress = Effect.fnUntraced(function* (this: ProgressStore, now: number) {
        this.lastRefreshAt = now;
        const [total, pending] = yield* this.countTotalAndPending;
        const percent = total === 0 ? ProgressStore.FULL_PERCENT : Math.round(((total - pending) / total) * ProgressStore.FULL_PERCENT);
        appAtomRegistry.set(this.snapshot, { percent, pending, total });

        return pending;
    });

    constructor(
        readonly snapshot: Atom.Writable<ProgressSnapshotInterface>,
        private readonly countTotalAndPending: Effect.Effect<readonly [number, number], DbError, Db>,
        private readonly throttleMs: number
    ) {}
}
