import { vi } from 'bun:test';

import { DEFAULT_SETTINGS, SettingsRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as Atom from 'effect/reactivity/Atom';
import * as Semaphore from 'effect/Semaphore';
import { AppState } from 'react-native';

import { emptyFn } from '@rnw-community/shared';

import { appAtomRegistry } from '../src/@generic/constant/app-atom-registry.constant';
import { aiCoordinatorSnapshotAtom } from '../src/ai/constant/ai-snapshot-atoms.constant';
import { DrainerStateEnum } from '../src/ai/enum/drainer-state.enum';
import { AiCoordinatorService } from '../src/ai/service/ai-coordinator.service';
import { AiEmbeddingStatusService } from '../src/ai/service/ai-embedding-status.service';
import { AiModelDownloadService } from '../src/ai/service/ai-model-download.service';
import { AiModelResidencyService } from '../src/ai/service/ai-model-residency.service';
import { AppleChatService } from '../src/ai/service/apple-chat.service';
import { EmbeddingDrainerService } from '../src/ai/service/embedding-drainer.service';
import { TranslationDrainerService } from '../src/ai/service/translation-drainer.service';
import { EmbeddingProgressStore } from '../src/ai/store/embedding-progress.store';
import { TranslationProgressStore } from '../src/ai/store/translation-progress.store';

import { inertDbLayer } from './fixture/inert-db-layer';
import { mockChatServiceLayer } from './fixture/mock-chat-service-layer';

import type { DrainerSnapshotInterface } from '../src/ai/interface/drainer-snapshot.interface';

vi.mock('react-native', () => import('./fixture/react-native-module'));

vi.mock('expo-constants', () => import('./fixture/expo-constants-module'));

vi.mock('../src/ai/service/ai-embedding-status.service', async () => ({
    AiEmbeddingStatusService: (await import('./fixture/mock-modules')).tagModule('Status')
}));
vi.mock('../src/ai/service/ai-model-download.service', async () => ({
    AiModelDownloadService: (await import('./fixture/mock-modules')).tagModule('Download')
}));
vi.mock('../src/ai/service/ai-model-residency.service', async () => ({
    AiModelResidencyService: (await import('./fixture/mock-modules')).tagModule('Residency')
}));
vi.mock('../src/ai/service/apple-chat.service', async () => ({
    AppleChatService: (await import('./fixture/mock-modules')).tagModule('AppleChat')
}));
vi.mock('../src/ai/service/chat.service', async () => ({ ChatService: (await import('./fixture/mock-modules')).tagModule('Chat') }));
vi.mock('../src/ai/service/embedding-drainer.service', async () => ({
    EmbeddingDrainerService: (await import('./fixture/mock-modules')).tagModule('EmbeddingDrainer')
}));
vi.mock('../src/ai/service/translation-drainer.service', async () => ({
    TranslationDrainerService: (await import('./fixture/mock-modules')).tagModule('TranslationDrainer')
}));
vi.mock('../src/ai/store/embedding-progress.store', async () => ({
    EmbeddingProgressStore: (await import('./fixture/mock-modules')).tagModule('EmbeddingStore')
}));
vi.mock('../src/ai/store/translation-progress.store', async () => ({
    TranslationProgressStore: (await import('./fixture/mock-modules')).tagModule('TranslationStore')
}));

const counters = { downloadStarts: 0, residencySuspends: 0, isDownloadSuspendFailing: false };

const settings = {
    ...DEFAULT_SETTINGS,
    isAiEnabled: true,
    isAiVoiceInputEnabled: false,
    isAiSuggestionsEnabled: false,
    isAiTranslationsEnabled: false
};

const downloadLayer = Layer.mock(AiModelDownloadService)({
    start: () => Effect.sync(() => void (counters.downloadStarts += 1)),
    suspend: () => (counters.isDownloadSuspendFailing ? Effect.die('download suspend failed') : Effect.void),
    modelPath: () => null
});

const chatLayer = mockChatServiceLayer(downloadLayer, { interrupt: Effect.void }, false);

const coordinatorLayer = Layer.effect(AiCoordinatorService, AiCoordinatorService.make).pipe(
    Layer.provide([
        Layer.mock(AiModelResidencyService)({
            drainLock: Semaphore.makeUnsafe(1),
            resume: () => Effect.void,
            suspend: () => Effect.suspend(() => ((counters.residencySuspends += 1) === 1 ? Effect.die('suspend failed') : Effect.void))
        }),
        chatLayer,
        Layer.mock(AppleChatService)({ interrupt: Effect.void }),
        Layer.mock(EmbeddingDrainerService)({ drainers: [] }),
        Layer.mock(AiEmbeddingStatusService)({}),
        Layer.mock(TranslationDrainerService)({
            stop: () => Effect.void,
            whenIdle: () => Effect.void,
            halt: () => Effect.void,
            schedule: () => Effect.void,
            cancelBoost: emptyFn,
            snapshot: Atom.make<DrainerSnapshotInterface>({ state: DrainerStateEnum.IDLE, pending: 0, errorMessage: null })
        }),
        Layer.mock(TranslationProgressStore)({ snapshot: Atom.make({ percent: 0, pending: 0, total: 0 }) }),
        Layer.mock(EmbeddingProgressStore)({ snapshot: Atom.make({ percent: 0, pending: 0, total: 0 }) }),
        downloadLayer,
        Layer.mock(SettingsRepository)({ getSettings: () => Effect.succeed(settings) })
    ])
);

const testLayer = coordinatorLayer.pipe(Layer.provideMerge([inertDbLayer, FetchHttpClient.layer]));

describe('AiCoordinatorService lifecycle', () => {
    it.live('can start again after a stop whose subsystem shutdown failed', () =>
        Effect.gen(function* () {
            appAtomRegistry.set(aiCoordinatorSnapshotAtom, { isAvailable: true, isSuspended: false });
            const coordinator = yield* AiCoordinatorService;
            yield* coordinator.start();
            const stopExit = yield* Effect.exit(coordinator.stop());
            yield* coordinator.start();

            expect(Exit.isFailure(stopExit)).toBe(true);
            expect(counters.downloadStarts).toBe(2);
        }).pipe(Effect.provide(testLayer))
    );

    it.live('starts again when the stop inside a restart fails', () =>
        Effect.gen(function* () {
            appAtomRegistry.set(aiCoordinatorSnapshotAtom, { isAvailable: true, isSuspended: false });
            counters.residencySuspends = 0;
            const coordinator = yield* AiCoordinatorService;
            yield* coordinator.start();
            const downloadStartsBefore = counters.downloadStarts;
            yield* Effect.exit(coordinator.restart());

            expect(counters.residencySuspends).toBe(1);
            expect(counters.downloadStarts).toBe(downloadStartsBefore + 1);
        }).pipe(Effect.provide(testLayer))
    );

    it.live('resumes when the stop on the return to the app fails', () =>
        Effect.gen(function* () {
            appAtomRegistry.set(aiCoordinatorSnapshotAtom, { isAvailable: true, isSuspended: false });
            counters.residencySuspends = 0;
            const addEventListener = vi.spyOn(AppState, 'addEventListener');
            const coordinator = yield* AiCoordinatorService;
            yield* coordinator.start();
            appAtomRegistry.update(aiCoordinatorSnapshotAtom, snapshot => ({ ...snapshot, isSuspended: true }));
            addEventListener.mock.lastCall?.[1]('active');
            yield* Effect.sleep(20);

            expect(counters.residencySuspends).toBe(1);
            expect(appAtomRegistry.get(aiCoordinatorSnapshotAtom).isSuspended).toBe(false);
            addEventListener.mockRestore();
        }).pipe(Effect.provide(testLayer))
    );

    it.live('still suspends model residency when the download suspend fails', () =>
        Effect.gen(function* () {
            appAtomRegistry.set(aiCoordinatorSnapshotAtom, { isAvailable: true, isSuspended: false });
            const coordinator = yield* AiCoordinatorService;
            yield* coordinator.start();
            counters.isDownloadSuspendFailing = true;
            const residencySuspendsBefore = counters.residencySuspends;
            const stopExit = yield* Effect.exit(coordinator.stop());

            expect(Exit.isFailure(stopExit)).toBe(true);
            expect(counters.residencySuspends).toBe(residencySuspendsBefore + 1);
        }).pipe(Effect.provide(testLayer))
    );
});
