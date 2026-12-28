import { AccountRepository, SyncErrorCodeEnum, SyncModeEnum, SyncRepository, SyncStatusEnum, SyncWarningEnum } from '@budgie/contracts';
import { startOfDay } from 'date-fns/startOfDay';
import * as Cause from 'effect/Cause';
import * as Clock from 'effect/Clock';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Latch from 'effect/Latch';
import * as Schema from 'effect/Schema';
import * as Semaphore from 'effect/Semaphore';

import { getErrorMessage, isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { UNKNOWN_SYNC_ERROR } from '../constant/unknown-sync-error.constant';
import { SyncRateLimitedError } from '../error/sync-rate-limited.error';
import { SyncWorkload } from '../port/sync-workload.port';
import { PollingSyncRateGate } from '../service/polling-sync-rate-gate.service';
import { SyncIntegrationTokenService } from '../service/sync-integration-token.service';

import { makeSyncService } from './make-sync-service.util';
import { resolveSyncErrorCode } from './resolve-sync-error-code.util';
import { resolveSyncProgressUpdate } from './resolve-sync-progress-update.util';

import type { PollingSyncServiceDefinitionInterface } from '../interface/polling-sync-service-definition.interface';
import type { SyncBatchResultInterface } from '../interface/sync-batch-result.interface';
import type { SyncEntityInterface, SyncUpdateEntityInterface } from '@budgie/contracts';

export const makePollingSyncService = Effect.fnUntraced(function* (definition: PollingSyncServiceDefinitionInterface) {
    const syncWorkload = yield* SyncWorkload;
    const syncRepository = yield* SyncRepository;
    const accountRepository = yield* AccountRepository;
    const syncIntegrationTokenService = yield* SyncIntegrationTokenService;
    const rateGate = yield* PollingSyncRateGate.make;
    const attemptSemaphore = yield* Semaphore.make(1);
    const forwardSyncStaleThresholdMs = definition.forwardSyncStaleThresholdMs ?? 2 * 60 * 1000;
    const makeProgress = (deferCooldown: boolean) => ({
        deferCooldown,
        settled: Latch.makeUnsafe(),
        latestImport: 0,
        staleBeforeMs: Number.NEGATIVE_INFINITY,
        retrySyncIds: new Set<number>(),
        visitedForwardIds: new Set<number>(),
        exhaustedSyncIds: new Set<number>()
    });
    let progress = makeProgress(false);
    let scheduledProgress: typeof progress | null = null;
    let lastScheduledResult = true;
    const isNotExhausted = (sync: SyncEntityInterface) =>
        sync.status !== SyncStatusEnum.FAILED || !progress.exhaustedSyncIds.has(sync.id) || progress.retrySyncIds.has(sync.id);
    const isPendingForward = (sync: SyncEntityInterface) =>
        isNotExhausted(sync) &&
        (!isDefined(sync.forwardSyncedAt) ||
            sync.forwardSyncedAt.getTime() < progress.staleBeforeMs ||
            !progress.visitedForwardIds.has(sync.id));
    const applyProgressUpdate =
        definition.applyProgressUpdate ??
        ((sync: SyncEntityInterface, result: SyncBatchResultInterface) =>
            Effect.flatMap(DateTime.nowAsDate, now => syncRepository.update(sync.id, resolveSyncProgressUpdate(sync, result, now))));
    let runDeadlineAtMs = Number.POSITIVE_INFINITY;
    let failedSyncId: number | null = null;
    let nextContinuationAtMs: number | null = null;

    const shouldStopProcessing = Effect.map(
        Clock.currentTimeMillis,
        nowMs => definition.isRunDeferred?.() === true || nowMs >= runDeadlineAtMs || rateGate.isBackedOff(nowMs)
    );
    const resolveSyncToken = (sync: SyncEntityInterface) =>
        syncIntegrationTokenService.resolveAccountToken(definition.provider, sync.accountId);

    const getCandidates = Effect.gen(function* () {
        const isBackwardSkipped = definition.isBackwardForegroundOnly === true && Number.isFinite(runDeadlineAtMs);
        const backwardSyncs = isBackwardSkipped ? [] : yield* syncRepository.getPendingBackwardSync(definition.provider);
        const now = yield* Clock.currentTimeMillis;
        if (definition.deferScheduledCooldown === true) {
            progress.staleBeforeMs = Math.min(now, Math.max(progress.staleBeforeMs, startOfDay(now).getTime()));
        }
        const thresholdMs = Math.min(forwardSyncStaleThresholdMs, now - progress.staleBeforeMs);
        const forwardSyncs = yield* syncRepository.getPendingForwardSync(definition.provider, thresholdMs);
        const candidates = [...backwardSyncs.filter(isNotExhausted), ...forwardSyncs.filter(isPendingForward)];
        if (progress.retrySyncIds.size > 0) {
            const isRevisit = ({ id, status }: SyncEntityInterface) =>
                (status === SyncStatusEnum.FAILED && progress.retrySyncIds.has(id)) || progress.visitedForwardIds.has(id);
            candidates.sort((left, right) => Number(isRevisit(left)) - Number(isRevisit(right)));
        }

        return candidates;
    });
    const hasCandidates = Effect.map(getCandidates, isNotEmptyArray);
    const processPendingSync = Effect.fnUntraced(function* (pendingSync: SyncEntityInterface) {
        failedSyncId = pendingSync.id;
        const token = yield* resolveSyncToken(pendingSync);
        const nextRequestAtMs = yield* rateGate.waitForRequest(token, runDeadlineAtMs, progress.deferCooldown);
        if (isDefined(nextRequestAtMs)) {
            nextContinuationAtMs = Number.isFinite(runDeadlineAtMs) ? null : nextRequestAtMs;

            return false;
        }

        if (yield* shouldStopProcessing) {
            return false;
        }

        progress.retrySyncIds.delete(pendingSync.id);
        progress.exhaustedSyncIds.delete(pendingSync.id);

        return yield* Effect.onExit(
            Effect.gen(function* () {
                yield* syncRepository.setStatus(pendingSync.id, SyncStatusEnum.SYNCING);
                const result = yield* Effect.ensuring(
                    definition.executeSyncBatch(pendingSync, token),
                    rateGate.recordCompletion(token, definition.rateLimitMs)
                );
                yield* applyProgressUpdate(pendingSync, result);
                progress.latestImport = result.transactions.reduce((latest, item) => Math.max(latest, item.time), 0);
                if (pendingSync.mode === SyncModeEnum.FORWARD && result.completed) {
                    progress.visitedForwardIds.add(pendingSync.id);
                }
                failedSyncId = null;

                return true;
            }),
            exit => (Exit.isSuccess(exit) && exit.value ? Effect.void : syncRepository.setStatus(pendingSync.id, pendingSync.status))
        );
    });

    const shouldYieldAfterBatch = Effect.fnUntraced(function* (rateLimitMs: number = definition.rateLimitMs) {
        const shouldYield = yield* rateGate.shouldYieldAfterBatch(runDeadlineAtMs, rateLimitMs, progress.deferCooldown);
        if (shouldYield && !Number.isFinite(runDeadlineAtMs)) {
            nextContinuationAtMs = rateLimitMs === 0 ? yield* Clock.currentTimeMillis : yield* rateGate.lastRequestReadyAtMs;
        }

        return shouldYield;
    });

    const runSyncPass = Effect.fnUntraced(function* () {
        const enabledSyncs = yield* syncRepository.getEnabledByProvider(definition.provider);
        if (!isNotEmptyArray(enabledSyncs) || (yield* shouldStopProcessing)) {
            return true;
        }

        if (isDefined(definition.beforeProcessRun)) {
            const syncTokens = yield* Effect.forEach(enabledSyncs, resolveSyncToken);
            yield* definition.beforeProcessRun([...new Set(syncTokens)]);
            if (yield* shouldStopProcessing) {
                return true;
            }
        }

        const lookup = definition.deferScheduledCooldown === true ? syncIntegrationTokenService.findLinkedToken : resolveSyncToken;
        const candidates = yield* getCandidates;
        const next = yield* rateGate.pickNext(candidates, lookup, progress.exhaustedSyncIds);
        if (!isDefined(next) || !(yield* processPendingSync(next))) {
            return true;
        }

        return (definition.isRunWorkComplete?.() !== true && ((yield* shouldYieldAfterBatch()) || (yield* shouldStopProcessing))) || null;
    });

    const credentialGroup = Effect.fnUntraced(function* (enabledSyncs: SyncEntityInterface[], failed: SyncEntityInterface) {
        const accounts = yield* accountRepository.findByIds(enabledSyncs.map(sync => sync.accountId));
        const integrationIdByAccountId = new Map(accounts.map(account => [account.id, account.integrationId]));
        const credentialGroupIntegrationId = integrationIdByAccountId.get(failed.accountId);

        return isDefined(credentialGroupIntegrationId)
            ? enabledSyncs.filter(sync => integrationIdByAccountId.get(sync.accountId) === credentialGroupIntegrationId)
            : [failed];
    });

    const handleError = Effect.fnUntraced(function* (cause: Cause.Cause<unknown>) {
        const error = Cause.squash(cause);
        if (Schema.is(SyncRateLimitedError)(error)) {
            return (yield* shouldYieldAfterBatch(error.retryAfterMs)) ? true : null;
        }

        const errorMessage = getErrorMessage(error, UNKNOWN_SYNC_ERROR);
        const lastErrorCode = resolveSyncErrorCode(error);
        const markFailed = (sync: SyncEntityInterface, patch: SyncUpdateEntityInterface) =>
            syncRepository.update(sync.id, { status: SyncStatusEnum.FAILED, lastError: errorMessage, lastErrorCode, ...patch });
        const enabledSyncs = yield* syncRepository.getEnabledByProvider(definition.provider);
        if (!isNotEmptyArray(enabledSyncs)) {
            return false;
        }

        const syncToRetry = enabledSyncs.find(sync => sync.id === failedSyncId) ?? enabledSyncs[0];
        if (definition.isRetryableError?.(error) !== false && syncToRetry.errorCount < 3) {
            yield* syncRepository.recordError(syncToRetry.id, errorMessage);
            const nowMs = yield* Clock.currentTimeMillis;
            if (progress.deferCooldown) {
                nextContinuationAtMs = nowMs + definition.rateLimitMs;

                return true;
            }
            yield* Effect.sleep(Math.min(definition.rateLimitMs, Math.max(0, runDeadlineAtMs - nowMs)));

            return null;
        }

        if (definition.shouldKeepSyncsEnabledAfterError?.(error) === true) {
            const regionWarning =
                lastErrorCode === SyncErrorCodeEnum.REGION_UNAVAILABLE ? { lastWarning: SyncWarningEnum.REGION_UNAVAILABLE } : {};
            yield* Effect.forEach(enabledSyncs, sync => markFailed(sync, regionWarning), { discard: true });

            return false;
        }

        const failedSyncs =
            definition.isCredentialWideError?.(error) === true ? yield* credentialGroup(enabledSyncs, syncToRetry) : [syncToRetry];
        const keepEnabled = definition.shouldKeepFailedSyncEnabledAfterError?.(error) === true;
        yield* Effect.forEach(failedSyncs, sync => markFailed(sync, { enabled: keepEnabled }), { discard: true });

        if ((keepEnabled || progress.deferCooldown) && isNotEmptyArray(failedSyncs)) {
            failedSyncs.forEach(sync => progress.exhaustedSyncIds.add(sync.id));
            failedSyncId = null;

            return (yield* shouldYieldAfterBatch(0)) ? true : null;
        }

        return false;
    });
    const canHandleError = (cause: Cause.Cause<unknown>) =>
        !Cause.hasInterruptsOnly(cause) && (!progress.deferCooldown || isDefined(failedSyncId));
    const runSyncLoop = Effect.fnUntraced(function* () {
        yield* definition.beforeSyncRun(runDeadlineAtMs);

        let result: boolean | null = null;
        while (!isDefined(result)) {
            result = yield* Effect.catchCauseIf(runSyncPass(), canHandleError, handleError);
        }

        return result && progress.exhaustedSyncIds.size === 0;
    });

    const runSyncAttempt = Effect.fnUntraced(
        function* (deadlineAtMs: number, runProgress: typeof progress | null) {
            progress = runProgress ?? (scheduledProgress ??= makeProgress(true));
            if (!isDefined(runProgress)) {
                progress.staleBeforeMs = (yield* Clock.currentTimeMillis) - forwardSyncStaleThresholdMs;
                progress.retrySyncIds = new Set(progress.exhaustedSyncIds);
            }
            runDeadlineAtMs = deadlineAtMs;
            failedSyncId = null;
            nextContinuationAtMs = null;

            const result = yield* runSyncLoop().pipe(Effect.ensuring(Effect.sync(() => definition.afterSyncRun?.())));
            const pending = isDefined(nextContinuationAtMs) && (isDefined(failedSyncId) || (yield* hasCandidates));
            if (progress.deferCooldown) {
                yield* syncWorkload.matchPendingPayments(pending, progress.latestImport);
                progress.latestImport = 0;
            }

            return { result, continuationAtMs: pending ? nextContinuationAtMs : null };
        },
        Effect.onExit(exit => {
            const suspended = Exit.isSuccess(exit) ? isDefined(exit.value.continuationAtMs) : Cause.hasInterruptsOnly(exit.cause);
            if (scheduledProgress !== progress || suspended) {
                return Effect.void;
            }

            lastScheduledResult = Exit.isSuccess(exit) && exit.value.result;
            scheduledProgress = null;

            return progress.settled.open;
        })
    );

    const startSync = Effect.fn('AbstractPollingSyncService.sync')(function* (deadlineAtMs: number, deferCooldown: boolean) {
        const runProgress = deferCooldown ? null : makeProgress(false);
        const { result, continuationAtMs } = yield* attemptSemaphore.withPermit(runSyncAttempt(deadlineAtMs, runProgress));
        if (isDefined<number>(continuationAtMs)) {
            const resume = Effect.fnUntraced(function* () {
                const current = runProgress ?? scheduledProgress;

                return isDefined(current) ? (yield* runSyncAttempt(Number.POSITIVE_INFINITY, current)).continuationAtMs : null;
            });
            yield* rateGate.scheduleContinuation(definition.provider, continuationAtMs, attemptSemaphore.withPermit(resume()));
        }

        return result;
    });

    const syncAvailable = Effect.asVoid(startSync(Number.POSITIVE_INFINITY, definition.deferScheduledCooldown === true));
    const requestSync = Effect.fnUntraced(function* () {
        if (definition.deferScheduledCooldown === true) {
            scheduledProgress ??= makeProgress(true);
        }
        yield* Effect.forkDetach(syncWorkload.run(syncAvailable).pipe(Effect.ignoreCause({ log: true })));
    });

    return {
        ...(yield* makeSyncService(definition, enabled =>
            definition.shouldRequestSyncWhenEnabled === true && enabled ? requestSync() : Effect.void
        )),
        sync: (deadlineAtMs: number = Number.POSITIVE_INFINITY) => startSync(deadlineAtMs, false),
        syncAvailable,
        syncCompletion: Effect.sync(() => scheduledProgress?.settled.await ?? lastScheduledResult),
        requestSync,
        updateAccountToken: (accountId: number, token: string) =>
            syncIntegrationTokenService.updateAccountToken(definition.provider, accountId, token)
    };
});
