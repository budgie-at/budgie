export interface LlamaToolResultMessageInterface {
    readonly role: 'tool';
    readonly content: string;
    readonly tool_call_id: string;
}
