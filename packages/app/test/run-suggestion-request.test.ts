import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import { isDefined } from '@rnw-community/shared';

import { getSuggestionSourceKey } from '../src/ai/utils/get-suggestion-source-key.util';
import { resolveSuggestionResult } from '../src/ai/utils/resolve-suggestion-result.util';
import { runSuggestionRequest } from '../src/ai/utils/run-suggestion-request.util';

import type { SuggestionRequestInterface } from '../src/ai/interface/suggestion-request.interface';
import type { SuggestionResultInterface } from '../src/ai/interface/suggestion-result.interface';
import type * as Fiber from 'effect/Fiber';

const EMBED_MILLIS = 60;

const makeForm = (suggest: (comment: string) => string[] | null = comment => [comment], embedMillis = EMBED_MILLIS) => {
    const started: string[] = [];
    let result: SuggestionResultInterface<string> = { request: null, status: 'idle', suggestions: [] };
    let request: SuggestionRequestInterface | null = null;
    let fiber: Fiber.Fiber<void> | null = null;

    return {
        started,
        change: (scopeKey: string, comment: string, sourceKey: string | null = null) =>
            Effect.gen(function* () {
                const next = { scopeKey, comment, sourceKey };
                const fetchSuggestions = Effect.suspend(() => {
                    started.push(comment);

                    const suggestions = suggest(comment);

                    return isDefined(suggestions) ? Effect.succeed(suggestions) : Effect.fail('busy');
                }).pipe(Effect.tap(Effect.sleep(embedMillis)), Effect.uninterruptible);

                fiber?.interruptUnsafe();
                fiber = yield* Effect.forkChild(
                    runSuggestionRequest(next, request, fetchSuggestions, update => {
                        result = update(result);
                    }),
                    { startImmediately: true }
                );
                request = next;
            }),
        read: () => {
            const { status, suggestions } = resolveSuggestionResult(result, request ?? { scopeKey: '', comment: '', sourceKey: null });

            return { status, suggestions };
        }
    };
};

describe('runSuggestionRequest', () => {
    it.effect('asks the model once per typing pause and keeps the previous suggestions on screen', () =>
        Effect.gen(function* () {
            const form = makeForm();
            yield* form.change('store', '');
            expect(form.started).toStrictEqual(['']);
            yield* TestClock.adjust(EMBED_MILLIS);

            for (const comment of ['d', 'di', 'din', 'dinn', 'dinne', 'dinner']) {
                yield* form.change('store', comment);
                yield* TestClock.adjust(250);
                expect(form.read()).toStrictEqual({ status: 'success', suggestions: [''] });
            }

            yield* TestClock.adjust(50);
            expect(form.started).toStrictEqual(['', 'dinner']);
            expect(form.read()).toStrictEqual({ status: 'success', suggestions: [''] });

            yield* TestClock.adjust(EMBED_MILLIS);
            expect(form.read()).toStrictEqual({ status: 'success', suggestions: ['dinner'] });
        })
    );

    it.effect('uses the latest comment at once when another field changes during a pause', () =>
        Effect.gen(function* () {
            const form = makeForm();
            yield* form.change('store', '');
            yield* TestClock.adjust(EMBED_MILLIS);
            yield* form.change('store', 'dinner');
            yield* form.change('cafe', 'dinner');

            expect(form.started).toStrictEqual(['', 'dinner']);
            expect(form.read()).toStrictEqual({ status: 'loading', suggestions: [] });

            yield* TestClock.adjust(1000);
            expect(form.started).toStrictEqual(['', 'dinner']);
            expect(form.read()).toStrictEqual({ status: 'success', suggestions: ['dinner'] });
        })
    );

    it.effect('keeps the tag fallback after a failed lookup while a new comment is debounced', () =>
        Effect.gen(function* () {
            const form = makeForm(comment => (comment === '' ? null : ['food']));
            yield* form.change('store', '');
            yield* TestClock.adjust(EMBED_MILLIS);
            expect(form.read().status).toBe('error');
            yield* form.change('store', 'dinner');
            yield* TestClock.adjust(299);
            expect(form.read().status).toBe('error');
            yield* TestClock.adjust(1 + EMBED_MILLIS);
            expect(form.read().suggestions).toEqual(['food']);
        })
    );

    it.effect('keeps the typing delay across translation-only metadata writes', () =>
        Effect.gen(function* () {
            const form = makeForm();
            const tag = { id: 1, title: 'Dinner', titleEn: null };
            const translated = { ...tag, titleEn: 'Dinner', titleTags: 'meal', tagsGeneratedAt: new Date(1) };
            yield* form.change('store', '', getSuggestionSourceKey([tag]));
            yield* TestClock.adjust(EMBED_MILLIS);
            yield* form.change('store', 'new', getSuggestionSourceKey([translated]));
            yield* TestClock.adjust(299);
            expect(form.started).toEqual(['']);
            expect(form.read().suggestions).toEqual(['']);
            yield* TestClock.adjust(1);
            expect(form.started).toEqual(['', 'new']);
            yield* TestClock.adjust(EMBED_MILLIS);
        })
    );

    it.effect('drops removed suggestions and fetches immediately when an equally sized list replaces the source while typing', () =>
        Effect.gen(function* () {
            const form = makeForm();
            const original = getSuggestionSourceKey([{ id: 1, title: 'removed' }]);
            yield* form.change('store', 'old', original);
            yield* TestClock.adjust(EMBED_MILLIS);
            yield* form.change('store', 'typing', original);
            expect(form.read().suggestions).toEqual(['old']);
            yield* form.change('store', 'new', getSuggestionSourceKey([{ id: 2, title: 'replacement' }]));
            expect(form.read()).toStrictEqual({ status: 'loading', suggestions: [] });
            expect(form.started).toEqual(['old', 'new']);
            yield* TestClock.adjust(EMBED_MILLIS);
            expect(form.read().suggestions).toEqual(['new']);
        })
    );

    it.effect('drops an older answer that arrives after a newer comment', () =>
        Effect.gen(function* () {
            const form = makeForm(comment => [comment], 500);
            yield* form.change('store', 'old');
            yield* form.change('store', 'new');

            yield* TestClock.adjust(500);
            expect(form.read()).toStrictEqual({ status: 'loading', suggestions: [] });

            yield* TestClock.adjust(300);
            expect(form.read()).toStrictEqual({ status: 'success', suggestions: ['new'] });
        })
    );

    it.effect('stays idle during a pause with nothing to show and reports loading once the model runs', () =>
        Effect.gen(function* () {
            const form = makeForm(() => []);
            yield* form.change('store', '');
            yield* TestClock.adjust(EMBED_MILLIS);
            yield* form.change('store', 'dinner');
            yield* TestClock.adjust(299);
            expect(form.read().status).toBe('idle');

            yield* TestClock.adjust(1);
            expect(form.read().status).toBe('loading');
            yield* TestClock.adjust(EMBED_MILLIS);
        })
    );

    it.effect('refreshes an unchanged comment at once', () =>
        Effect.gen(function* () {
            const form = makeForm();
            yield* form.change('store', 'dinner');
            yield* TestClock.adjust(EMBED_MILLIS);
            yield* form.change('store', 'dinner');

            expect(form.started).toStrictEqual(['dinner', 'dinner']);
            yield* TestClock.adjust(EMBED_MILLIS);
        })
    );
});
