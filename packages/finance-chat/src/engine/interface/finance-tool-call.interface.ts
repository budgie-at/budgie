export interface FinanceToolCallInterface {
    readonly id: string;
    readonly function: { readonly name: string; readonly arguments: string };
}
