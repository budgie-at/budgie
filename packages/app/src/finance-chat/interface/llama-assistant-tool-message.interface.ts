import type { LlamaToolCallInterface } from './llama-tool-call.interface';

export interface LlamaAssistantToolMessageInterface {
    readonly role: 'assistant';
    readonly content: string;
    readonly tool_calls: readonly LlamaToolCallInterface[];
}
