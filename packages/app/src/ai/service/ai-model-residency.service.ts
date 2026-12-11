import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Semaphore from 'effect/Semaphore';
import * as Stream from 'effect/Stream';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { appAtomRegistry } from '../../@generic/constant/app-atom-registry.constant';
import { isAiEnabled } from '../../@generic/utils/is-ai-enabled.util';
import { AiSubsystemNameEnum } from '../enum/ai-subsystem-name.enum';
import { AiSubsystemStatusEnum } from '../enum/ai-subsystem-status.enum';
import { AiSubsystemServiceInterface } from '../interface/ai-subsystem-service.interface';
import { MODEL_IDLE_RELEASE_DELAY_MS } from '../utils/ai-constants.util';

import { AiModelDownloadService } from './ai-model-download.service';
import { ChatService } from './chat.service';
import { LocalEmbeddingService } from './embedding.service';
import { SttService } from './stt.service';

import type { NativeCallError } from '../../@generic/error/native-call.error';
import type * as Fiber from 'effect/Fiber';

export class AiModelResidencyService extends Context.Service<AiModelResidencyService>()('@budgie/app/AiModelResidencyService', {
    make: Effect.gen(function* () {
        const chatService = yield* ChatService;
        const localEmbeddingService = yield* LocalEmbeddingService;
        const sttService = yield* SttService;
        const aiModelDownloadService = yield* AiModelDownloadService;
        const layerScope = yield* Effect.scope;
        const subsystems: Record<AiSubsystemNameEnum, AiSubsystemServiceInterface> = {
            [AiSubsystemNameEnum.CHAT]: chatService.model,
            [AiSubsystemNameEnum.EMBEDDING]: localEmbeddingService.model,
            [AiSubsystemNameEnum.STT]: sttService
        };
        const leases = new Map<AiSubsystemNameEnum, number>();
        const idleTimers = new Map<AiSubsystemNameEnum, Fiber.Fiber<void, NativeCallError>>();
        const lock = yield* Semaphore.make(1);
        const drainLock = yield* Semaphore.make(1);
        let isCompletionsWatching = false;
        let isSuspended = false;
        let enabledSubsystems: ReadonlySet<AiSubsystemNameEnum> = new Set();

        const getLeaseCount = (subsystem: AiSubsystemNameEnum): number => leases.get(subsystem) ?? 0;

        const getStatus = (subsystem: AiSubsystemNameEnum): AiSubsystemStatusEnum =>
            appAtomRegistry.get(subsystems[subsystem].snapshot).status;

        const clearIdleTimer = (subsystem: AiSubsystemNameEnum): void => {
            idleTimers.get(subsystem)?.interruptUnsafe();
            idleTimers.delete(subsystem);
        };

        const loadWhileLeased = Effect.fn('AiModelResidencyService.loadWhileLeased')(function* (subsystem: AiSubsystemNameEnum) {
            if (!isAiEnabled() || isSuspended || !enabledSubsystems.has(subsystem) || !isPositiveNumber(getLeaseCount(subsystem))) {
                return;
            }
            if (getStatus(subsystem) !== AiSubsystemStatusEnum.ERROR) {
                yield* subsystems[subsystem].start;
            }
        });

        const unloadWhileUnleased = Effect.fn('AiModelResidencyService.unloadWhileUnleased')(function* (subsystem: AiSubsystemNameEnum) {
            if (!isPositiveNumber(getLeaseCount(subsystem))) {
                yield* subsystems[subsystem].stop;
            }
        });

        const loadDownloadedWhileLeased = Effect.fn('AiModelResidencyService.loadDownloadedWhileLeased')(function* (
            subsystem: AiSubsystemNameEnum
        ) {
            if (isAiEnabled() && !isSuspended && isPositiveNumber(getLeaseCount(subsystem))) {
                yield* subsystems[subsystem].start;
            }
        });

        const release = Effect.fn('AiModelResidencyService.release')(function* (subsystem: AiSubsystemNameEnum) {
            const remaining = Math.max(0, getLeaseCount(subsystem) - 1);
            leases.set(subsystem, remaining);
            if (isPositiveNumber(remaining)) {
                return;
            }
            clearIdleTimer(subsystem);
            const idleReleaseFiber = yield* Effect.forkIn(
                Effect.delay(Effect.uninterruptible(lock.withPermit(unloadWhileUnleased(subsystem))), MODEL_IDLE_RELEASE_DELAY_MS),
                layerScope
            );
            idleTimers.set(subsystem, idleReleaseFiber);
        });

        const ensureCompletionsWatching = Effect.suspend(() => {
            if (!isAiEnabled() || isCompletionsWatching) {
                return Effect.void;
            }

            isCompletionsWatching = true;

            return Effect.forkIn(
                Stream.runForEach(aiModelDownloadService.completions, subsystem => lock.withPermit(loadDownloadedWhileLeased(subsystem))),
                layerScope,
                { startImmediately: true }
            ).pipe(Effect.asVoid);
        });

        return {
            drainLock,
            acquire: Effect.fn('AiModelResidencyService.acquire')(function* (subsystem: AiSubsystemNameEnum) {
                yield* ensureCompletionsWatching;
                clearIdleTimer(subsystem);
                leases.set(subsystem, getLeaseCount(subsystem) + 1);
                if (
                    !isAiEnabled() ||
                    isSuspended ||
                    !enabledSubsystems.has(subsystem) ||
                    getStatus(subsystem) === AiSubsystemStatusEnum.ERROR
                ) {
                    return false;
                }
                yield* lock.withPermit(loadWhileLeased(subsystem));

                return getStatus(subsystem) === AiSubsystemStatusEnum.READY;
            }),
            acquireDownloaded: Effect.fn('AiModelResidencyService.acquireDownloaded')(function* (subsystem: AiSubsystemNameEnum) {
                yield* ensureCompletionsWatching;
                if (
                    !isAiEnabled() ||
                    isSuspended ||
                    !isDefined(aiModelDownloadService.modelPath(subsystem)) ||
                    getStatus(subsystem) === AiSubsystemStatusEnum.ERROR
                ) {
                    return false;
                }
                clearIdleTimer(subsystem);
                leases.set(subsystem, getLeaseCount(subsystem) + 1);
                yield* lock.withPermit(loadDownloadedWhileLeased(subsystem));

                if (getStatus(subsystem) === AiSubsystemStatusEnum.READY) {
                    return true;
                }
                yield* release(subsystem);

                return false;
            }),
            release,
            releaseNow: Effect.fn('AiModelResidencyService.releaseNow')(function* (subsystem: AiSubsystemNameEnum) {
                leases.set(subsystem, Math.max(0, getLeaseCount(subsystem) - 1));
                clearIdleTimer(subsystem);
                yield* lock.withPermit(unloadWhileUnleased(subsystem));
            }),
            suspend: Effect.fn('AiModelResidencyService.suspend')(function* () {
                isSuspended = true;
                Object.values(AiSubsystemNameEnum).forEach(subsystem => {
                    clearIdleTimer(subsystem);
                });
                yield* lock.withPermit(
                    Effect.forEach(Object.values(subsystems), service => service.stop, {
                        concurrency: 'unbounded',
                        discard: true
                    })
                );
            }),
            resume: Effect.fn('AiModelResidencyService.resume')(function* (subsystemsToEnable: ReadonlySet<AiSubsystemNameEnum>) {
                yield* ensureCompletionsWatching;
                isSuspended = false;
                enabledSubsystems = subsystemsToEnable;
                yield* lock.withPermit(
                    Effect.forEach(
                        Object.values(AiSubsystemNameEnum),
                        subsystem => (enabledSubsystems.has(subsystem) ? loadWhileLeased(subsystem) : subsystems[subsystem].stop),
                        { discard: true }
                    )
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(AiModelResidencyService, AiModelResidencyService.make).pipe(
        Layer.provide([ChatService.layer, LocalEmbeddingService.layer, SttService.layer, AiModelDownloadService.layer])
    );
}
