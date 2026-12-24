import { expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ChatInvoker } from '../src/chat/service/chat-invoker.service';
import { TAG_GENERATION_SYSTEM_PROMPT } from '../src/suggestion/constant/translation-prompt.constant';
import { TranslationLlmService } from '../src/suggestion/service/translation-llm.service';

import { TestDbLayer } from './test-context';

const translateWith = (translation: string, tags: string, title: string) =>
    Effect.flatMap(TranslationLlmService, translationLlmService => translationLlmService.translate(title)).pipe(
        Effect.provide(
            TranslationLlmService.layer.pipe(
                Layer.provide(
                    Layer.succeed(ChatInvoker, {
                        isReady: Effect.succeed(true),
                        generate: systemPrompt => Effect.succeed(systemPrompt === TAG_GENERATION_SYSTEM_PROMPT ? tags : translation)
                    })
                )
            )
        )
    );

layer(TestDbLayer)('TranslationLlmService', it => {
    it.effect('translates a Latin-script title in another language instead of keeping it', () =>
        Effect.gen(function* () {
            const result = yield* translateWith('Groceries', 'groceries, food', 'Lebensmittel');

            expect(result).toEqual({ titleEn: 'groceries', titleTags: 'groceries, food' });
        })
    );

    it.effect('drops a label the model puts before the answer', () =>
        Effect.gen(function* () {
            const result = yield* translateWith('Translation: coffee', 'Search keywords: coffee, cafe, Coffee', 'Кава');

            expect(result).toEqual({ titleEn: 'coffee', titleTags: 'coffee, cafe' });
        })
    );

    it.effect('keeps a colon that belongs to the title instead of treating it as a label', () =>
        Effect.gen(function* () {
            const result = yield* translateWith('Kids: school', 'kids: school, education', 'Діти: школа');

            expect(result).toEqual({ titleEn: 'kids: school', titleTags: 'kids: school, education' });
        })
    );
});
