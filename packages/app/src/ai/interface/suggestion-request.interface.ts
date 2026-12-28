export interface SuggestionRequestInterface {
    readonly scopeKey: string;
    readonly source: readonly unknown[] | null;
    readonly comment: string;
}
