import { AiInvokeError, ChatInvoker, TranslationLlmService } from '@budgie/ai';
import { CategoryRepository, DEFAULT_SETTINGS, SettingsRepository, TagRepository } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as Atom from 'effect/reactivity/Atom';
import * as Semaphore from 'effect/Semaphore';
import { vi } from 'vitest';

import { Workload } from '../src/@generic/service/workload.service';
import { AiContentRejectedError } from '../src/ai/error/ai-content-rejected.error';
import { AiModelResidencyService } from '../src/ai/service/ai-model-residency.service';
import { TranslationDrainerService } from '../src/ai/service/translation-drainer.service';
import { TranslationProgressStore } from '../src/ai/store/translation-progress.store';

import { inertDbLayer } from './fixture/inert-db-layer';

vi.mock('react-native', () => import('./fixture/react-native-module'));
vi.mock('expo-constants', () => import('./fixture/expo-constants-module'));
vi.mock('../src/ai/service/ai-model-residency.service', async () => ({
    AiModelResidencyService: (await import('./fixture/mock-modules')).tagModule('Residency')
}));
vi.mock('../src/ai/store/translation-progress.store', async () => ({
    TranslationProgressStore: (await import('./fixture/mock-modules')).tagModule('TranslationStore')
}));
vi.mock('../src/ai/layer/chat-invoker-router.layer', async () => ({
    chatInvokerRouterLayer: (await import('effect/Layer')).empty
}));

const stored: [number, string, string, string][] = [];

const harnessLayer = (translate: TranslationLlmService['Service']['translate']) =>
    Layer.effect(TranslationDrainerService, TranslationDrainerService.make).pipe(
        Layer.provide([
            Layer.mock(CategoryRepository)({
                findUntranslated: () => Effect.succeed([{ id: 7, title: 'Привіт ' }]),
                updateTranslationForTitle: (id, title, titleEn, titleTags) =>
                    Effect.sync(() => void stored.push([id, title, titleEn, titleTags]))
            }),
            Layer.mock(TagRepository)({ findUntranslated: () => Effect.succeed([]) }),
            Layer.mock(TranslationLlmService)({ translate }),
            Layer.mock(TranslationProgressStore)({ snapshot: Atom.make({ percent: 0, pending: 0, total: 0 }) }),
            Layer.mock(AiModelResidencyService)({ drainLock: Semaphore.makeUnsafe(1) }),
            Layer.mock(SettingsRepository)({ getSettings: () => Effect.succeed(DEFAULT_SETTINGS) }),
            Layer.mock(ChatInvoker)({ isReady: Effect.succeed(true) }),
            Workload.layer
        ])
    );

const runFirstRow = (translate: TranslationLlmService['Service']['translate']) =>
    Effect.flatMap(TranslationDrainerService, service => Effect.flatMap(service.fetchPending(1), rows => Effect.isSuccess(rows[0]))).pipe(
        Effect.provide(harnessLayer(translate).pipe(Layer.provideMerge([inertDbLayer, FetchHttpClient.layer])))
    );

describe('TranslationDrainerService content rejection', () => {
    it.effect('stores a pass-through translation when the model rejects the title', () =>
        Effect.gen(function* () {
            stored.length = 0;

            const isSuccess = yield* runFirstRow(() =>
                Effect.fail(AiInvokeError.make({ cause: AiContentRejectedError.make({ isUnsupportedLocale: false }) }))
            );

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

    it.effect('leaves the row untranslated and skips it on the next fetch when the locale is unsupported', () =>
        Effect.gen(function* () {
            stored.length = 0;
            let translateCalls = 0;
            const translate: TranslationLlmService['Service']['translate'] = () =>
                Effect.suspend(() => {
                    translateCalls += 1;

                    return Effect.fail(AiInvokeError.make({ cause: AiContentRejectedError.make({ isUnsupportedLocale: true }) }));
                });

            const rows = yield* Effect.flatMap(TranslationDrainerService, service =>
                Effect.gen(function* () {
                    const first = yield* service.fetchPending(1);
                    yield* Effect.all(first);
                    const second = yield* service.fetchPending(1);

                    return { first, second };
                })
            ).pipe(Effect.provide(harnessLayer(translate).pipe(Layer.provideMerge([inertDbLayer, FetchHttpClient.layer]))));

            expect(rows.first).toHaveLength(1);
            expect(rows.second).toHaveLength(0);
            expect(translateCalls).toBe(1);
            expect(stored).toEqual([]);
        })
    );
});
