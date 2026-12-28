import { isNotEmptyArray } from '@rnw-community/shared';

import type { SuggestionRequestInterface } from '../interface/suggestion-request.interface';
import type { SuggestionResultInterface } from '../interface/suggestion-result.interface';

export const resolveSuggestionResult = <T>(
    result: SuggestionResultInterface<T>,
    request: SuggestionRequestInterface
): SuggestionResultInterface<T> =>
    result.request?.scopeKey === request.scopeKey &&
    result.request.sourceKey === request.sourceKey &&
    (result.request.comment === request.comment || result.status === 'error' || isNotEmptyArray(result.suggestions))
        ? result
        : { request, status: 'idle', suggestions: [] };
