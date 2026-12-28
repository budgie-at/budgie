import * as Effect from 'effect/Effect';

import { isNotEmptyArray } from '@rnw-community/shared';

import type { SuggestionRequestInterface } from '../interface/suggestion-request.interface';
import type { SuggestionResultInterface } from '../interface/suggestion-result.interface';

const COMMENT_PAUSE_MILLIS = 300;

export const runSuggestionRequest = <T, E, R>(
    request: SuggestionRequestInterface,
    previousRequest: SuggestionRequestInterface | null,
    fetchSuggestions: Effect.Effect<T[], E, R>,
    updateResult: (update: (previous: SuggestionResultInterface<T>) => SuggestionResultInterface<T>) => void
): Effect.Effect<void, never, R> => {
    const isCommentChange =
        previousRequest?.scopeKey === request.scopeKey &&
        previousRequest.sourceKey === request.sourceKey &&
        previousRequest.comment !== request.comment;
    const run = Effect.sync(() => {
        updateResult(previous =>
            isCommentChange && isNotEmptyArray(previous.suggestions) ? previous : { request, status: 'loading', suggestions: [] }
        );
    }).pipe(
        Effect.andThen(fetchSuggestions),
        Effect.match({
            onSuccess: suggestions => {
                updateResult(() => ({ request, status: 'success', suggestions }));
            },
            onFailure: () => {
                updateResult(() => ({ request, status: 'error', suggestions: [] }));
            }
        })
    );

    return isCommentChange ? Effect.delay(run, COMMENT_PAUSE_MILLIS) : run;
};
