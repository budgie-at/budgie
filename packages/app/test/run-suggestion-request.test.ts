import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import { resolveSuggestionResult } from '../src/ai/utils/resolve-suggestion-result.util';
import { runSuggestionRequest } from '../src/ai/utils/run-suggestion-request.util';

import type { SuggestionRequestInterface } from '../src/ai/interface/suggestion-request.interface';
import type { SuggestionResultInterface } from '../src/ai/interface/suggestion-result.interface';
import type * as Fiber from 'effect/Fiber';

const EMBED_MILLIS = 60;

const makeForm = (suggest: (comment: string) => string[] = comment => [comment], embedMillis = EMBED_MILLIS) => {
    const started: string[] = [];
    let result: SuggestionResultInterface<string> = { request: null, status: 'idle', suggestions: [] };
    let request: SuggestionRequestInterface | null = null;
    let fiber: Fiber.Fiber<void> | null = null;

    return {
        started,
        change: (scopeKey: string, comment: string) =>
            Effect.gen(function* () {
                const next = { scopeKey, comment };
                const fetchSuggestions = Effect.sync(() => {
                    started.push(comment);

                    return suggest(comment);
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
            const { status, suggestions } = resolveSuggestionResult(result, request ?? { scopeKey: '', comment: '' });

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
