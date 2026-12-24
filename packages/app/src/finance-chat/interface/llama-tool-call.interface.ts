export interface LlamaToolCallInterface {
    readonly type: 'function';
    readonly id: string;
    readonly function: { readonly name: string; readonly arguments: string };
}
