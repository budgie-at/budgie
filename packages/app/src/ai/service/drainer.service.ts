import {
    CategoryEntityTable,
    TagEntityTable,
    TransactionEntityTable,
    TransactionEntryEntityTable,
    TransactionTagsEntityTable,
    YIELD_TO_UI
} from '@budgie/contracts';
import { getTableName } from 'drizzle-orm';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as FiberHandle from 'effect/FiberHandle';
import * as Latch from 'effect/Latch';
import * as Option from 'effect/Option';
import * as Ref from 'effect/Ref';
import * as Schedule from 'effect/Schedule';
import * as Semaphore from 'effect/Semaphore';
import * as Stream from 'effect/Stream';
import * as SubscriptionRef from 'effect/SubscriptionRef';
import { AppState } from 'react-native';

import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';

import { appAtomRegistry } from '../../@generic/constant/app-atom-registry.constant';
import { DatabaseChangeService } from '../../@generic/drizzle/service/database-change.service';
import { Workload } from '../../@generic/service/workload.service';
import { waitForIdle } from '../../@generic/utils/wait-for-idle.util';
import { DrainerModelLeaseEnum } from '../enum/drainer-model-lease.enum';
import { DrainerStateEnum } from '../enum/drainer-state.enum';
import { DrainerConfigInterface } from '../interface/drainer-config.interface';
import { getAiErrorMessage } from '../utils/get-ai-error-message.util';
import { patchAtom } from '../utils/patch-atom.util';

import type { AiModelResidencyService } from './ai-model-residency.service';
import type { Db } from '@budgie/contracts';
import type * as Context from 'effect/Context';

export const makeDrainer = Effect.fnUntraced(function* <E>(
    config: DrainerConfigInterface<E>,
    modelResidency: Context.Service.Shape<typeof AiModelResidencyService>
) {
    const workload = yield* Workload;
    const databaseChangeService = yield* Effect.serviceOption(DatabaseChangeService);
    const loop = yield* FiberHandle.make();
    const retryTimer = yield* FiberHandle.make();
    const foregroundWatch = yield* FiberHandle.make();
    const changeWatch = yield* FiberHandle.make();
    const wakeLatch = Latch.makeUnsafe(false);
    const batchLock = yield* Semaphore.make(1);
    const isStarted = yield* Ref.make(false);
    const consecutiveFailures = yield* Ref.make(0);
    const pollDelay = yield* Ref.make(config.relaxedIntervalMs);
    const { snapshot } = config;
    const maxConsecutiveFailures = 5;
    const maxStalledBoostBatches = 2;
    const countRetryDelayMs = 50;
    const idleIntervalMs = 300_000;
    const drainLockBusyRescheduleMs = 1_000;
    const errorAutoRetryMs = 30_000;
    const sqliteBusyPattern = /database is locked|SQLITE_BUSY/iu;
    const blockedStates = new Set([DrainerStateEnum.BOOSTING, DrainerStateEnum.PAUSED, DrainerStateEnum.ERROR]);
    const wakeTables: ReadonlySet<string> = new Set(
        [TransactionEntityTable, TransactionEntryEntityTable, TransactionTagsEntityTable, CategoryEntityTable, TagEntityTable].map(table =>
            getTableName(table)
        )
    );

    const readState = (): DrainerStateEnum => appAtomRegistry.get(snapshot).state;

    const isSafe = Effect.gen(function* () {
        const isForegroundIdle = (yield* SubscriptionRef.get(workload.foregroundCount)) === 0;

        return (yield* Ref.get(isStarted)) && AppState.currentState === 'active' && isForegroundIdle;
    });

    const canSchedule = Effect.map(isSafe, safe => safe && !blockedStates.has(readState()));

    const isBoosting = Effect.map(isSafe, safe => safe && readState() === DrainerStateEnum.BOOSTING);

    const halt = Effect.fn('Drainer.halt')(function* () {
        yield* FiberHandle.run(loop, Effect.interrupt);
    });

    const whenIdle = Effect.fn('Drainer.whenIdle')(function* () {
        yield* batchLock.withPermit(Effect.void);
    });

    const cancelBoost = (): void => {
        if (readState() === DrainerStateEnum.BOOSTING) {
            patchAtom(snapshot, { state: DrainerStateEnum.IDLE });
        }
    };

    const refreshPending = Effect.fnUntraced(function* (count: typeof config.countPending) {
        const pending = yield* Effect.option(count);
        if (Option.isSome(pending)) {
            patchAtom(snapshot, { pending: pending.value });
        }
        yield* Ref.set(pollDelay, Option.contains(pending, 0) ? idleIntervalMs : config.relaxedIntervalMs);

        return pending;
    });

    const retryCount = <T>(count: Effect.Effect<number, T, Db>) =>
        Effect.retry(count, { times: 2, schedule: Schedule.spaced(countRetryDelayMs) });
    const boostPending = refreshPending(retryCount(config.countPending));
    const settleBatch = Effect.ignore(config.afterBatch);
    const reportProgress = config.progress?.refresh() ?? Effect.void;
    let progressDue = false;
    const fetchBatch = (limit: number) =>
        Effect.map(config.fetchPending(limit), rows => {
            progressDue ||= isDefined(config.progress) && isNotEmptyArray(rows);

            return rows;
        });
    const finalizeBatch = Effect.gen(function* () {
        yield* settleBatch;
        yield* refreshPending(config.countPending);
        if (progressDue && isDefined(config.progress)) {
            progressDue = !(yield* Effect.isSuccess(retryCount(config.progress.refreshPending())));
            if (progressDue) {
                yield* Ref.set(pollDelay, config.relaxedIntervalMs);
            }
        } else {
            yield* reportProgress;
        }
        yield* YIELD_TO_UI;
    });

    const withModel = (use: Effect.Effect<void, E, Db>): Effect.Effect<boolean, E, Db> =>
        Effect.acquireUseRelease(
            Effect.gen(function* () {
                const leaseMode = yield* config.modelLeaseMode ?? Effect.succeed(DrainerModelLeaseEnum.ENABLED);

                if (leaseMode === DrainerModelLeaseEnum.NONE) {
                    return { isReady: true, shouldRelease: false };
                }

                if (leaseMode === DrainerModelLeaseEnum.DOWNLOADED) {
                    const isReady = yield* modelResidency.acquireDownloaded(config.subsystem);

                    return { isReady, shouldRelease: isReady };
                }

                const isReady = yield* modelResidency.acquire(config.subsystem);

                return { isReady, shouldRelease: true };
            }),
            ({ isReady }) => (isReady ? Effect.as(use, true) : Effect.succeed(false)),
            ({ shouldRelease }) => (shouldRelease ? modelResidency.release(config.subsystem) : Effect.void)
        );

    const runRow = Effect.fnUntraced(function* (row: Effect.Effect<void, E, Db>, retry: Effect.Effect<void, never, Db>) {
        const exit = yield* Effect.exit(row);
        if (Exit.isSuccess(exit)) {
            yield* Ref.set(consecutiveFailures, 0);

            return;
        }
        const message = exit.cause.pipe(Cause.squash, getAiErrorMessage);
        if (sqliteBusyPattern.test(message)) {
            return;
        }
        if ((yield* Ref.updateAndGet(consecutiveFailures, failures => failures + 1)) < maxConsecutiveFailures) {
            return;
        }
        patchAtom(snapshot, { state: DrainerStateEnum.ERROR, errorMessage: message });
        yield* FiberHandle.run(
            retryTimer,
            Effect.delay(
                Effect.suspend(() => (readState() === DrainerStateEnum.ERROR ? retry : Effect.void)),
                errorAutoRetryMs
            )
        );
    });

    const processRows = Effect.fnUntraced(function* (rows: Effect.Effect<void, E, Db>[], retry: Effect.Effect<void, never, Db>) {
        for (const [index, row] of rows.entries()) {
            if (!(yield* isSafe) || readState() === DrainerStateEnum.ERROR) {
                return;
            }
            yield* runRow(row, retry);
            if ((index + 1) % config.yieldEveryRows === 0 && index + 1 < rows.length) {
                yield* YIELD_TO_UI;
            }
        }
    });

    const relaxedTick = Effect.fn('Drainer.relaxedTick')(function* (retry: Effect.Effect<void, never, Db>) {
        const outcome = yield* modelResidency.drainLock.withPermitsIfAvailable(1)(
            fetchBatch(config.relaxedBatchSize).pipe(
                Effect.flatMap(rows => (isEmptyArray(rows) ? Effect.succeed(true) : withModel(processRows(rows, retry)))),
                Effect.tapCause(Effect.logError),
                Effect.orElseSucceed(() => true),
                Effect.ensuring(finalizeBatch)
            )
        );

        if (Option.isNone(outcome)) {
            return drainLockBusyRescheduleMs;
        }

        return outcome.value ? yield* Ref.get(pollDelay) : errorAutoRetryMs;
    });

    const waitForNextTick = (delay: number): Effect.Effect<void> =>
        delay === idleIntervalMs ? Effect.asVoid(Effect.timeoutOption(wakeLatch.await, delay)) : Effect.sleep(delay);

    const drain = Effect.fn('Drainer.drain')(function* (retry: Effect.Effect<void, never, Db>) {
        let delay = yield* Ref.get(pollDelay);
        while (yield* canSchedule) {
            yield* waitForNextTick(delay);
            yield* waitForIdle;
            if (!(yield* canSchedule)) {
                return;
            }
            yield* wakeLatch.close;
            delay = yield* Effect.uninterruptible(batchLock.withPermit(relaxedTick(retry)));
        }
    });

    const retry = Effect.fn('Drainer.retry')(function* (): Effect.fn.Return<void, never, Db> {
        yield* Ref.set(consecutiveFailures, 0);
        patchAtom(snapshot, { state: DrainerStateEnum.IDLE, errorMessage: null });
        if (yield* canSchedule) {
            yield* FiberHandle.run(loop, drain(retry()));
        }
    });

    const schedule = Effect.fn('Drainer.schedule')(function* () {
        if (yield* canSchedule) {
            yield* FiberHandle.run(loop, drain(retry()));
        }
    });

    const boostRows = Effect.fnUntraced(function* () {
        let processed = 0;
        let stalledBatches = 0;
        const initialPending = yield* boostPending;
        if (Option.isNone(initialPending)) {
            return;
        }
        let lowestPending = initialPending.value;
        while (stalledBatches < maxStalledBoostBatches && (yield* isBoosting)) {
            const rows = yield* fetchBatch(config.boostBatchSize);
            if (isEmptyArray(rows)) {
                return;
            }
            for (const row of rows) {
                if (!(yield* isBoosting)) {
                    return;
                }
                yield* runRow(row, retry());
                processed += 1;
                yield* processed % config.yieldEveryRows === 0 ? YIELD_TO_UI : Effect.void;
            }
            yield* settleBatch;
            yield* reportProgress;
            const pending = yield* boostPending;
            if (Option.isNone(pending)) {
                return;
            }
            stalledBatches = pending.value < lowestPending ? 0 : stalledBatches + 1;
            lowestPending = Math.min(lowestPending, pending.value);
        }
    });

    const runBoost = Effect.fn('Drainer.runBoost')(function* () {
        if (!(yield* isSafe) || readState() === DrainerStateEnum.PAUSED) {
            return;
        }
        yield* Ref.set(consecutiveFailures, 0);
        patchAtom(snapshot, { state: DrainerStateEnum.BOOSTING, errorMessage: null });
        yield* withModel(boostRows()).pipe(Effect.ensuring(finalizeBatch));
    });

    const finishBoost = Effect.fn('Drainer.finishBoost')(function* () {
        cancelBoost();
        yield* schedule();
    });

    return {
        snapshot,
        fetchPending: config.fetchPending,
        whenIdle,
        halt,
        schedule,
        retry,
        cancelBoost,
        start: Effect.fn('Drainer.start')(function* () {
            if (yield* Ref.getAndSet(isStarted, true)) {
                return;
            }
            if (Option.isSome(databaseChangeService)) {
                yield* FiberHandle.run(
                    changeWatch,
                    Stream.runForEach(
                        databaseChangeService.value.changes.pipe(Stream.filter(tables => tables.some(table => wakeTables.has(table)))),
                        () => wakeLatch.open
                    )
                );
            }
            yield* refreshPending(config.countPending);
            yield* FiberHandle.run(
                foregroundWatch,
                Stream.runForEach(SubscriptionRef.changes(workload.foregroundCount), count => (count > 0 ? halt() : schedule()))
            );
        }),
        stop: Effect.fn('Drainer.stop')(function* () {
            yield* Ref.set(isStarted, false);
            yield* halt();
            yield* FiberHandle.clear(retryTimer);
            yield* FiberHandle.clear(foregroundWatch);
            yield* FiberHandle.clear(changeWatch);
            if (readState() !== DrainerStateEnum.PAUSED) {
                patchAtom(snapshot, { state: DrainerStateEnum.IDLE });
            }
        }),
        pause: Effect.fn('Drainer.pause')(function* () {
            if (readState() === DrainerStateEnum.PAUSED) {
                return;
            }
            cancelBoost();
            yield* halt();
            yield* FiberHandle.clear(retryTimer);
            yield* whenIdle();
            patchAtom(snapshot, { state: DrainerStateEnum.PAUSED });
        }),
        resume: Effect.fn('Drainer.resume')(function* () {
            if (readState() !== DrainerStateEnum.PAUSED) {
                return;
            }
            patchAtom(snapshot, { state: DrainerStateEnum.IDLE });
            yield* refreshPending(config.countPending);
            yield* schedule();
        }),
        boost: Effect.fn('Drainer.boost')(function* () {
            if (readState() === DrainerStateEnum.BOOSTING) {
                return;
            }
            yield* halt();
            yield* batchLock.withPermit(Effect.ensuring(modelResidency.drainLock.withPermitsIfAvailable(1)(runBoost()), finishBoost()));
        })
    };
});
