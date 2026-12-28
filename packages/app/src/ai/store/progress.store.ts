import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Semaphore from 'effect/Semaphore';

import { appAtomRegistry } from '../../@generic/constant/app-atom-registry.constant';
import { AiRebuildResultEnum } from '../enum/ai-rebuild-result.enum';
import { ProgressSnapshotInterface } from '../interface/progress-snapshot.interface';
import { patchAtom } from '../utils/patch-atom.util';

import type { makeDrainer } from '../service/drainer.service';
import type { AiInvokeError } from '@budgie/ai';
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

    readonly rebuild = Effect.fn('ProgressStore.rebuild')(
        function* (
            this: ProgressStore,
            reset: Effect.Effect<unknown, DbError, Db>,
            drainer: Pick<Effect.Success<ReturnType<typeof makeDrainer<DbError | AiInvokeError>>>, 'pause' | 'resume' | 'boost'>
        ) {
            if (!appAtomRegistry.get(this.snapshot).isRebuilding) {
                const beginRebuild = Effect.tap(reset, () =>
                    Effect.sync(() => void patchAtom(this.snapshot, { isRebuilding: true, percent: 0 }))
                );
                yield* Effect.acquireUseRelease(
                    drainer.pause(),
                    () => this.lock.withPermit(Effect.uninterruptible(beginRebuild)),
                    () => drainer.resume()
                );
                yield* Effect.ignore(this.refreshPending());
            }
            yield* drainer.boost();

            return appAtomRegistry.get(this.snapshot).isRebuilding ? AiRebuildResultEnum.DEFERRED : AiRebuildResultEnum.COMPLETED;
        },
        effect =>
            this.rebuildLock
                .withPermitsIfAvailable(1)(effect)
                .pipe(Effect.map(Option.getOrElse(() => AiRebuildResultEnum.DEFERRED)))
    );

    private readonly rebuildLock = Semaphore.makeUnsafe(1);
    private readonly lock = Semaphore.makeUnsafe(1);
    private lastRefreshAt = 0;

    private readonly updateProgress = Effect.fnUntraced(function* (this: ProgressStore, now: number) {
        const [total, pending] = yield* this.countTotalAndPending;
        this.lastRefreshAt = now;
        const percent = total === 0 ? ProgressStore.FULL_PERCENT : Math.round(((total - pending) / total) * ProgressStore.FULL_PERCENT);
        const isRebuilding = pending > 0 && appAtomRegistry.get(this.snapshot).isRebuilding;
        appAtomRegistry.set(this.snapshot, { percent, pending, total, ...(isRebuilding && { isRebuilding }) });

        return pending;
    });

    constructor(
        readonly snapshot: Atom.Writable<ProgressSnapshotInterface>,
        private readonly countTotalAndPending: Effect.Effect<readonly [number, number], DbError, Db>,
        private readonly throttleMs: number
    ) {}
}
