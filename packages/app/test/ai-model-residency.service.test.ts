import { vi } from 'bun:test';

import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Atom from 'effect/reactivity/Atom';
import * as Stream from 'effect/Stream';

import { emptyFn } from '@rnw-community/shared';

import { AiSubsystemNameEnum } from '../src/ai/enum/ai-subsystem-name.enum';
import { AiSubsystemStatusEnum } from '../src/ai/enum/ai-subsystem-status.enum';
import { AiModelDownloadService } from '../src/ai/service/ai-model-download.service';
import { AiModelResidencyService } from '../src/ai/service/ai-model-residency.service';
import { LocalEmbeddingService } from '../src/ai/service/embedding.service';
import { LlamaModelService } from '../src/ai/service/llama-model.service';
import { SttService } from '../src/ai/service/stt.service';

import { mockChatServiceLayer } from './fixture/mock-chat-service-layer';

import type { LlamaSubsystemSnapshotInterface } from '../src/ai/interface/llama-subsystem-snapshot.interface';
import type { SttSnapshotInterface } from '../src/ai/interface/stt-snapshot.interface';

const llamaState = {
    initCount: 0,
    shouldFailInit: false
};

vi.mock('react-native', () => import('./fixture/react-native-module'));

vi.mock('expo-constants', () => ({ default: { expoConfig: { extra: { aiEnabled: true } } } }));

vi.mock('llama.rn', () => ({
    initLlama: () => {
        llamaState.initCount += 1;

        return llamaState.shouldFailInit ? Promise.reject(new Error('init failed')) : Promise.resolve({ release: () => Promise.resolve() });
    }
}));

vi.mock('../src/ai/service/ai-model-download.service', () => import('./fixture/ai-model-download-service-module'));
vi.mock('../src/ai/service/chat.service', () => import('./fixture/chat-service-module'));
vi.mock('../src/ai/service/embedding.service', async () => ({
    LocalEmbeddingService: (await import('./fixture/mock-modules')).tagModule('Embedding')
}));
vi.mock('../src/ai/service/stt.service', async () => ({
    SttService: (await import('./fixture/mock-modules')).tagModule('Stt')
}));

const setup = (modelPath: string | null, shouldFailInit = false) => {
    llamaState.initCount = 0;
    llamaState.shouldFailInit = shouldFailInit;
    const downloadLayer = Layer.mock(AiModelDownloadService)({
        completions: Stream.empty,
        modelPath: subsystem => (subsystem === AiSubsystemNameEnum.CHAT ? modelPath : null)
    });
    const chatLayer = mockChatServiceLayer(downloadLayer, {}, false);
    const embeddingLayer = Layer.unwrap(
        Effect.map(AiModelDownloadService, download =>
            Layer.mock(LocalEmbeddingService)({
                model: new LlamaModelService(
                    {
                        name: AiSubsystemNameEnum.EMBEDDING,
                        contextSize: 1,
                        embedding: true,
                        snapshot: Atom.make<LlamaSubsystemSnapshotInterface>({ status: AiSubsystemStatusEnum.IDLE, errorMessage: null })
                    },
                    download
                )
            })
        )
    ).pipe(Layer.provide(downloadLayer));
    const sttLayer = Layer.mock(SttService)({
        snapshot: Atom.make<SttSnapshotInterface>({
            status: AiSubsystemStatusEnum.IDLE,
            errorMessage: null,
            committedTranscription: '',
            nonCommittedTranscription: ''
        }),
        start: Effect.void,
        stop: Effect.void,
        streamInsert: emptyFn
    });

    return Layer.effect(AiModelResidencyService, AiModelResidencyService.make).pipe(
        Layer.provide([chatLayer, embeddingLayer, sttLayer, downloadLayer])
    );
};

const runAcquireDownloaded = (modelPath: string | null, shouldFailInit = false, suspendFirst = false) =>
    Effect.gen(function* () {
        const residency = yield* AiModelResidencyService;
        if (suspendFirst) {
            yield* residency.suspend();
        }
        const acquired = yield* residency.acquireDownloaded(AiSubsystemNameEnum.CHAT);

        return { acquired, initCount: llamaState.initCount };
    }).pipe(Effect.provide(setup(modelPath, shouldFailInit)));

describe('AiModelResidencyService.acquireDownloaded', () => {
    it.effect('loads a downloaded model even when not in enabledSubsystems', () =>
        Effect.map(runAcquireDownloaded('/models/qwen.gguf'), result => {
            expect(result).toEqual({ acquired: true, initCount: 1 });
        })
    );

    it.effect('returns false without starting when the model file is not on disk', () =>
        Effect.map(runAcquireDownloaded(null), result => {
            expect(result).toEqual({ acquired: false, initCount: 0 });
        })
    );

    it.effect('returns false and releases the lease when start does not reach READY', () =>
        Effect.map(runAcquireDownloaded('/models/qwen.gguf', true), result => {
            expect(result).toEqual({ acquired: false, initCount: 1 });
        })
    );

    it.effect('returns false without starting while suspended', () =>
        Effect.map(runAcquireDownloaded('/models/qwen.gguf', false, true), result => {
            expect(result).toEqual({ acquired: false, initCount: 0 });
        })
    );
});
