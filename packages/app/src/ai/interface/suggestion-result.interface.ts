import type { SuggestionRequestInterface } from './suggestion-request.interface';
import type { SuggestionInternalStatus } from '@budgie/ai';

export interface SuggestionResultInterface<T> {
    readonly request: SuggestionRequestInterface | null;
    readonly status: SuggestionInternalStatus;
    readonly suggestions: T[];
}
