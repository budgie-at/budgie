import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Atom from 'effect/reactivity/Atom';
import { beforeEach, vi } from 'vitest';

import { AiSubsystemNameEnum } from '../src/ai/enum/ai-subsystem-name.enum';
import { AiSubsystemStatusEnum } from '../src/ai/enum/ai-subsystem-status.enum';
import { AiModelDownloadService } from '../src/ai/service/ai-model-download.service';
import { LlamaModelService } from '../src/ai/service/llama-model.service';
import { CHAT_CONTEXT_SIZE } from '../src/ai/utils/ai-constants.util';

import type { LlamaSubsystemSnapshotInterface } from '../src/ai/interface/llama-subsystem-snapshot.interface';

interface InitParamsInterface {
    readonly n_ctx: number;
    readonly cache_type_k?: string;
    readonly cache_type_v?: string;
    readonly flash_attn_type?: string;
}

const { initLlamaMock, tagModule } = vi.hoisted(() => ({
    initLlamaMock: vi.fn<(params: InitParamsInterface) => Promise<object>>(),
    tagModule: async (name: string) => {
        const Context = await import('effect/Context');
        const Layer = await import('effect/Layer');

        return Object.assign(Context.Service<object>(`test/${name}`), { layer: Layer.empty });
    }
}));

vi.mock('llama.rn', () => ({ initLlama: initLlamaMock }));
vi.mock('../src/ai/service/ai-model-download.service', async () => ({ AiModelDownloadService: await tagModule('Download') }));

const FAKE_CONTEXT = { release: () => Promise.resolve() };

const makeModel = (isKvCacheQuantized: boolean) =>
    Effect.map(
        AiModelDownloadService,
        download =>
            new LlamaModelService(
                {
                    name: AiSubsystemNameEnum.CHAT,
                    contextSize: CHAT_CONTEXT_SIZE,
                    embedding: false,
                    isKvCacheQuantized,
                    snapshot: Atom.make<LlamaSubsystemSnapshotInterface>({ status: AiSubsystemStatusEnum.IDLE, errorMessage: null })
                },
                download
            )
    ).pipe(Effect.provide(Layer.mock(AiModelDownloadService)({ modelPath: () => '/models/chat.gguf' })));

describe('LlamaModelService KV cache', () => {
    beforeEach(() => {
        initLlamaMock.mockReset();
    });

    it('uses a 4096 token context for chat', () => {
        expect(CHAT_CONTEXT_SIZE).toBe(4096);
    });

    it.effect('initializes the chat model once with a q8_0 KV cache and Flash Attention', () =>
        Effect.gen(function* () {
            initLlamaMock.mockResolvedValue(FAKE_CONTEXT);
            const model = yield* makeModel(true);

            yield* model.start;

            expect(model.isReady).toBe(true);
            expect(initLlamaMock).toHaveBeenCalledTimes(1);
            expect(initLlamaMock.mock.calls[0]?.[0]).toMatchObject({
                n_ctx: 4096,
                cache_type_k: 'q8_0',
                cache_type_v: 'q8_0',
                flash_attn_type: 'on'
            });
        })
    );

    it.effect('falls back to the default f16 cache at the same context when the quantized init is rejected', () =>
        Effect.gen(function* () {
            initLlamaMock.mockImplementation(params =>
                params.cache_type_v === 'q8_0'
                    ? Promise.reject(new Error('quantized V cache needs flash attention'))
                    : Promise.resolve(FAKE_CONTEXT)
            );
            const model = yield* makeModel(true);

            yield* model.start;

            expect(model.isReady).toBe(true);
            expect(initLlamaMock).toHaveBeenCalledTimes(2);
            expect(initLlamaMock.mock.calls[1]?.[0]).toMatchObject({ n_ctx: 4096 });
            expect(initLlamaMock.mock.calls[1]?.[0]).not.toHaveProperty('cache_type_v');
            expect(initLlamaMock.mock.calls[1]?.[0]).not.toHaveProperty('flash_attn_type');
        })
    );

    it.effect('reports an error status when both initializations are rejected', () =>
        Effect.gen(function* () {
            initLlamaMock.mockRejectedValue(new Error('out of memory'));
            const model = yield* makeModel(true);

            yield* model.start;

            expect(model.isReady).toBe(false);
            expect(initLlamaMock).toHaveBeenCalledTimes(2);
        })
    );

    it.effect('leaves models that do not opt in on the default cache', () =>
        Effect.gen(function* () {
            initLlamaMock.mockResolvedValue(FAKE_CONTEXT);
            const model = yield* makeModel(false);

            yield* model.start;

            expect(initLlamaMock).toHaveBeenCalledTimes(1);
            expect(initLlamaMock.mock.calls[0]?.[0]).not.toHaveProperty('cache_type_k');
        })
    );
});
