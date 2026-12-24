import { TranslationLlmService } from '@budgie/ai';
import { AiLanguageModelEnum, CategoryRepository, SettingsRepository, TagRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { appAtomRegistry } from '../../@generic/constant/app-atom-registry.constant';
import { Workload } from '../../@generic/service/workload.service';
import { translationDrainerSnapshotAtom } from '../constant/ai-snapshot-atoms.constant';
import { AiSubsystemNameEnum } from '../enum/ai-subsystem-name.enum';
import { DrainerModelLeaseEnum } from '../enum/drainer-model-lease.enum';
import { chatInvokerRouterLayer } from '../layer/chat-invoker-router.layer';
import { TranslationProgressStore } from '../store/translation-progress.store';
import { isAiContentRejected } from '../utils/is-ai-content-rejected.util';

import { AiModelDownloadService } from './ai-model-download.service';
import { AiModelResidencyService } from './ai-model-residency.service';
import { AppleChatService } from './apple-chat.service';
import { makeDrainer } from './drainer.service';

import type { AiInvokeError } from '@budgie/ai';
import type { CategoryEntityInterface, Db, DbError } from '@budgie/contracts';

export class TranslationDrainerService extends Context.Service<TranslationDrainerService>()('@budgie/app/TranslationDrainerService', {
    make: Effect.gen(function* () {
        const categoryRepository = yield* CategoryRepository;
        const tagRepository = yield* TagRepository;
        const translationLlmService = yield* TranslationLlmService;
        const translationProgressStore = yield* TranslationProgressStore;
        const aiModelResidencyService = yield* AiModelResidencyService;
        const aiModelDownloadService = yield* AiModelDownloadService;
        const appleChatService = yield* AppleChatService;
        const settingsRepository = yield* SettingsRepository;

        const resolveLeaseMode = Effect.gen(function* () {
            const settings = yield* Effect.orDie(settingsRepository.getSettings());

            if (settings.aiLanguageModel === AiLanguageModelEnum.QWEN_1_7B) {
                return DrainerModelLeaseEnum.ENABLED;
            }

            if (yield* appleChatService.isReady) {
                return DrainerModelLeaseEnum.NONE;
            }

            return DrainerModelLeaseEnum.DOWNLOADED;
        });

        const isTranslationRunnable = Effect.map(
            resolveLeaseMode,
            mode => mode !== DrainerModelLeaseEnum.DOWNLOADED || isDefined(aiModelDownloadService.modelPath(AiSubsystemNameEnum.CHAT))
        );

        const translateRow = (
            row: Pick<CategoryEntityInterface, 'id' | 'title'>,
            updateTranslation: (id: number, title: string, titleEn: string, titleTags: string) => Effect.Effect<void, DbError, Db>
        ): Effect.Effect<void, DbError | AiInvokeError, Db> =>
            translationLlmService.translate(row.title).pipe(
                Effect.catchIf(isAiContentRejected, () => Effect.succeed({ titleEn: row.title.trim().toLowerCase(), titleTags: '' })),
                Effect.flatMap(result => updateTranslation(row.id, row.title, result.titleEn, result.titleTags))
            );

        const fetchRows = Effect.fnUntraced(function* (limit: number) {
            const categoryLimit = Math.ceil(limit / 2);
            const [categories, tags] = yield* Effect.all(
                [categoryRepository.findUntranslated(categoryLimit), tagRepository.findUntranslated(limit - categoryLimit)],
                { concurrency: 'unbounded' }
            );

            return [
                ...categories.map(row =>
                    translateRow(row, (id, title, titleEn, titleTags) =>
                        categoryRepository.updateTranslationForTitle(id, title, titleEn, titleTags)
                    )
                ),
                ...tags.map(row =>
                    translateRow(row, (id, title, titleEn, titleTags) =>
                        tagRepository.updateTranslationForTitle(id, title, titleEn, titleTags)
                    )
                )
            ];
        });

        return yield* makeDrainer<DbError | AiInvokeError>(
            {
                subsystem: AiSubsystemNameEnum.CHAT,
                modelLeaseMode: resolveLeaseMode,
                relaxedIntervalMs: 5000,
                relaxedBatchSize: 3,
                boostBatchSize: 5,
                yieldEveryRows: 2,
                snapshot: translationDrainerSnapshotAtom,
                fetchPending: limit =>
                    Effect.flatMap(isTranslationRunnable, isRunnable => (isRunnable ? fetchRows(limit) : Effect.succeed([]))),
                countPending: Effect.map(
                    translationProgressStore.refresh(),
                    () => appAtomRegistry.get(translationProgressStore.snapshot).pending
                ),
                afterBatch: Effect.void
            },
            aiModelResidencyService
        );
    })
}) {
    static readonly layer = Layer.effect(TranslationDrainerService, TranslationDrainerService.make).pipe(
        Layer.provide([
            CategoryRepository.layer,
            TagRepository.layer,
            SettingsRepository.layer,
            AppleChatService.layer,
            AiModelDownloadService.layer,
            TranslationLlmService.layer.pipe(Layer.provide(chatInvokerRouterLayer)),
            TranslationProgressStore.layer,
            AiModelResidencyService.layer,
            Workload.layer
        ])
    );
}
