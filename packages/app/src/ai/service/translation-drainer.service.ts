import { ChatInvoker, TranslationLlmService } from '@budgie/ai';
import { AiLanguageModelEnum, CategoryRepository, SettingsRepository, TagRepository } from '@budgie/contracts';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';

import { isDefined } from '@rnw-community/shared';

import { appAtomRegistry } from '../../@generic/constant/app-atom-registry.constant';
import { Workload } from '../../@generic/service/workload.service';
import { translationDrainerSnapshotAtom } from '../constant/ai-snapshot-atoms.constant';
import { AiSubsystemNameEnum } from '../enum/ai-subsystem-name.enum';
import { AiContentRejectedError } from '../error/ai-content-rejected.error';
import { chatInvokerRouterLayer } from '../layer/chat-invoker-router.layer';
import { TranslationProgressStore } from '../store/translation-progress.store';
import { isAiContentRejected } from '../utils/is-ai-content-rejected.util';

import { AiModelResidencyService } from './ai-model-residency.service';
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
        const settingsRepository = yield* SettingsRepository;
        const chatInvoker = yield* ChatInvoker;
        const isQwenSelected = Effect.map(
            Effect.orDie(settingsRepository.getSettings()),
            settings => settings.aiLanguageModel === AiLanguageModelEnum.QWEN_1_7B
        );

        const isContentRejectedError = Schema.is(AiContentRejectedError);
        const isUnsupportedLocaleRejection = (error: unknown): boolean =>
            Predicate.hasProperty(error, 'cause') && isContentRejectedError(error.cause) && error.cause.isUnsupportedLocale;
        const rejectedKeys = new Set<string>();
        let rejectedScope = '';

        const translateRow = (
            key: string,
            row: Pick<CategoryEntityInterface, 'id' | 'title'>,
            updateTranslation: (id: number, title: string, titleEn: string, titleTags: string) => Effect.Effect<void, DbError, Db>
        ): Effect.Effect<void, DbError | AiInvokeError, Db> =>
            translationLlmService.translate(row.title).pipe(
                Effect.catchIf(isAiContentRejected, error =>
                    isUnsupportedLocaleRejection(error)
                        ? Effect.sync(() => void rejectedKeys.add(key)).pipe(Effect.as(null))
                        : Effect.succeed({ titleEn: row.title.trim().toLowerCase(), titleTags: '' })
                ),
                Effect.flatMap(result =>
                    isDefined(result) ? updateTranslation(row.id, row.title, result.titleEn, result.titleTags) : Effect.void
                )
            );

        const isTranslationRunnable = Effect.flatMap(isQwenSelected, isQwen => (isQwen ? Effect.succeed(true) : chatInvoker.isReady));

        const fetchRows = Effect.fnUntraced(function* (limit: number) {
            const { aiLanguageModel, language } = yield* Effect.orDie(settingsRepository.getSettings());
            const scope = `${aiLanguageModel}:${language}`;

            if (scope !== rejectedScope) {
                rejectedScope = scope;
                rejectedKeys.clear();
            }

            const categoryLimit = Math.ceil(limit / 2);
            const tagLimit = limit - categoryLimit;
            const [categories, tags] = yield* Effect.all(
                [
                    categoryRepository.findUntranslated(categoryLimit + rejectedKeys.size),
                    tagRepository.findUntranslated(tagLimit + rejectedKeys.size)
                ],
                { concurrency: 'unbounded' }
            );
            const pendingCategories = categories.filter(row => !rejectedKeys.has(`category:${row.id}`)).slice(0, categoryLimit);
            const pendingTags = tags.filter(row => !rejectedKeys.has(`tag:${row.id}`)).slice(0, tagLimit);

            return [
                ...pendingCategories.map(row =>
                    translateRow(`category:${row.id}`, row, (id, title, titleEn, titleTags) =>
                        categoryRepository.updateTranslationForTitle(id, title, titleEn, titleTags)
                    )
                ),
                ...pendingTags.map(row =>
                    translateRow(`tag:${row.id}`, row, (id, title, titleEn, titleTags) =>
                        tagRepository.updateTranslationForTitle(id, title, titleEn, titleTags)
                    )
                )
            ];
        });

        return yield* makeDrainer<DbError | AiInvokeError>(
            {
                subsystem: AiSubsystemNameEnum.CHAT,
                isModelLeaseRequired: isQwenSelected,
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
            chatInvokerRouterLayer,
            TranslationLlmService.layer.pipe(Layer.provide(chatInvokerRouterLayer)),
            TranslationProgressStore.layer,
            AiModelResidencyService.layer,
            Workload.layer
        ])
    );
}
