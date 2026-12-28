import { vi } from 'bun:test';

import { AiInvokeError, TranslationLlmService } from '@budgie/ai';
import { AiLanguageModelEnum, CategoryRepository, DbError, DEFAULT_SETTINGS, SettingsRepository, TagRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as Atom from 'effect/reactivity/Atom';
import * as Semaphore from 'effect/Semaphore';

import { Workload } from '../src/@generic/service/workload.service';
import { AiContentRejectedError } from '../src/ai/error/ai-content-rejected.error';
import { AiModelDownloadService } from '../src/ai/service/ai-model-download.service';
import { AiModelResidencyService } from '../src/ai/service/ai-model-residency.service';
import { AppleChatService } from '../src/ai/service/apple-chat.service';
import { TranslationDrainerService } from '../src/ai/service/translation-drainer.service';
import { ProgressStore } from '../src/ai/store/progress.store';
import { TranslationProgressStore } from '../src/ai/store/translation-progress.store';

import { inertDbLayer } from './fixture/inert-db-layer';

vi.mock('../src/ai/service/apple-chat.service', async () => ({
    AppleChatService: (await import('./fixture/mock-modules')).tagModule('AppleChat')
}));
vi.mock('../src/ai/store/translation-progress.store', async () => ({
    TranslationProgressStore: (await import('./fixture/mock-modules')).tagModule('TranslationStore')
}));
vi.mock('../src/ai/layer/chat-invoker-router.layer', async () => ({
    chatInvokerRouterLayer: (await import('effect/Layer')).empty
}));
vi.mock('../src/ai/service/ai-model-residency.service', () => import('./fixture/ai-model-residency-service-module'));
vi.mock('../src/ai/service/ai-model-download.service', () => import('./fixture/ai-model-download-service-module'));
vi.mock('expo-constants', () => import('./fixture/expo-constants-module'));
vi.mock('react-native', () => ({ AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) } }));

const stored: [number, string, string, string][] = [];

interface HarnessConfigInterface {
    readonly translate: TranslationLlmService['Service']['translate'];
    readonly aiLanguageModel?: AiLanguageModelEnum;
    readonly isAppleReady?: boolean;
    readonly downloadedChatPath?: string | null;
    readonly leaseCalls?: string[];
    readonly maxFetches?: number;
    readonly countPending?: Effect.Effect<number, DbError>;
}

const harnessLayer = ({
    translate,
    aiLanguageModel = AiLanguageModelEnum.QWEN_1_7B,
    isAppleReady = true,
    downloadedChatPath = null,
    leaseCalls = [],
    countPending = Effect.succeed(0),
    maxFetches = Number.POSITIVE_INFINITY
}: HarnessConfigInterface) => {
    let fetches = 0;

    return Layer.effect(TranslationDrainerService, TranslationDrainerService.make).pipe(
        Layer.provide([
            Layer.mock(CategoryRepository)({
                findUntranslated: () =>
                    Effect.sync(() => {
                        if (fetches >= maxFetches) {
                            return [];
                        }
                        fetches += 1;

                        return [{ id: 6 + fetches, title: 'Привіт ' }];
                    }),
                updateTranslationForTitle: (id, title, titleEn, titleTags) =>
                    Effect.sync(() => void stored.push([id, title, titleEn, titleTags]))
            }),
            Layer.mock(TagRepository)({ findUntranslated: () => Effect.succeed([]) }),
            Layer.mock(TranslationLlmService)({ translate }),
            Layer.succeed(
                TranslationProgressStore,
                new ProgressStore(
                    Atom.keepAlive(Atom.make({ percent: 0, pending: 0, total: 0 })),
                    Effect.map(countPending, pending => [maxFetches, pending] as const),
                    0
                )
            ),
            Layer.mock(AiModelResidencyService)({
                drainLock: Semaphore.makeUnsafe(1),
                acquire: () =>
                    Effect.sync(() => {
                        leaseCalls.push('acquire');

                        return true;
                    }),
                acquireDownloaded: () =>
                    Effect.sync(() => {
                        leaseCalls.push('acquireDownloaded');

                        return downloadedChatPath !== null;
                    }),
                release: () =>
                    Effect.sync(() => {
                        leaseCalls.push('release');
                    })
            }),
            Layer.mock(AiModelDownloadService)({ modelPath: () => downloadedChatPath }),
            Layer.mock(AppleChatService)({ isReady: Effect.succeed(isAppleReady) }),
            Layer.mock(SettingsRepository)({ getSettings: () => Effect.succeed({ ...DEFAULT_SETTINGS, aiLanguageModel }) }),
            Workload.layer
        ])
    );
};

const runFirstRow = (translate: TranslationLlmService['Service']['translate']) =>
    Effect.flatMap(TranslationDrainerService, service => Effect.flatMap(service.fetchPending(1), rows => Effect.isSuccess(rows[0]))).pipe(
        Effect.provide(harnessLayer({ translate }).pipe(Layer.provideMerge([inertDbLayer, FetchHttpClient.layer])))
    );

describe('TranslationDrainerService content rejection', () => {
    it.effect('stores a pass-through translation when the model rejects the title', () =>
        Effect.gen(function* () {
            stored.length = 0;

            const isSuccess = yield* runFirstRow(() => Effect.fail(AiInvokeError.make({ cause: AiContentRejectedError.make({}) })));

            expect(isSuccess).toBe(true);
            expect(stored).toEqual([[7, 'Привіт ', 'привіт', '']]);
        })
    );

    it.effect('still fails the row for other invoke errors', () =>
        Effect.gen(function* () {
            stored.length = 0;

            const isSuccess = yield* runFirstRow(() => Effect.fail(AiInvokeError.make({ cause: new Error('boom') })));

            expect(isSuccess).toBe(false);
            expect(stored).toEqual([]);
        })
    );
});

describe('TranslationDrainerService boosts', () => {
    const runBoost = (config: Omit<HarnessConfigInterface, 'translate'>) => {
        const layer = harnessLayer({
            translate: () => Effect.succeed({ titleEn: 'hello', titleTags: 'greeting' }),
            maxFetches: 1,
            ...config
        }).pipe(Layer.provideMerge([inertDbLayer, FetchHttpClient.layer]));

        return Effect.flatMap(TranslationDrainerService, service =>
            Effect.gen(function* () {
                yield* service.start();
                yield* service.boost();
                yield* service.stop();
            })
        ).pipe(Effect.provide(layer));
    };

    it.live('drains translations when two progress reads fail after the first write', () =>
        Effect.gen(function* () {
            stored.length = 0;
            let failures = 0;
            const leaseCalls: string[] = [];
            yield* runBoost({
                leaseCalls,
                maxFetches: 4,
                countPending: Effect.suspend(() => {
                    if (stored.length > 0 && failures < 2) {
                        failures += 1;

                        return Effect.fail(DbError.make({ cause: new Error('SQLITE_BUSY') }));
                    }

                    return Effect.succeed(4 - stored.length);
                })
            });
            expect(failures).toBe(2);
            expect(stored.map(([id]) => id)).toEqual([7, 8, 9, 10]);
            expect(leaseCalls).toEqual(['acquire', 'release']);
        })
    );

    it.live('acquires downloaded Budgie Lite when Apple Intelligence is selected on an unsupported language', () =>
        Effect.gen(function* () {
            stored.length = 0;
            const leaseCalls: string[] = [];

            yield* runBoost({
                aiLanguageModel: AiLanguageModelEnum.APPLE_FOUNDATION,
                isAppleReady: false,
                downloadedChatPath: 'file:///qwen.gguf',
                leaseCalls
            });

            expect(stored).toEqual([[7, 'Привіт ', 'hello', 'greeting']]);
            expect(leaseCalls).toEqual(['acquireDownloaded', 'release']);
        })
    );

    it.effect('skips fetching and never force-downloads Budgie Lite when Apple is not ready and no local chat model exists', () =>
        Effect.gen(function* () {
            const leaseCalls: string[] = [];
            const layer = harnessLayer({
                translate: () => Effect.succeed({ titleEn: 'hello', titleTags: '' }),
                aiLanguageModel: AiLanguageModelEnum.APPLE_FOUNDATION,
                isAppleReady: false,
                downloadedChatPath: null,
                leaseCalls
            }).pipe(Layer.provideMerge([inertDbLayer, FetchHttpClient.layer]));

            const rows = yield* Effect.flatMap(TranslationDrainerService, service => service.fetchPending(1)).pipe(Effect.provide(layer));

            expect(rows).toEqual([]);
            expect(leaseCalls).toEqual([]);
        })
    );

    it.live('keeps Apple routing lease-free when Apple Intelligence is ready for the app language', () =>
        Effect.gen(function* () {
            stored.length = 0;
            const leaseCalls: string[] = [];

            yield* runBoost({
                aiLanguageModel: AiLanguageModelEnum.APPLE_FOUNDATION,
                isAppleReady: true,
                downloadedChatPath: 'file:///qwen.gguf',
                leaseCalls
            });

            expect(stored).toEqual([[7, 'Привіт ', 'hello', 'greeting']]);
            expect(leaseCalls).toEqual([]);
        })
    );
});
