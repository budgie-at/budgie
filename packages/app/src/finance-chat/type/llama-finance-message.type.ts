import type { LlamaAssistantToolMessageInterface } from '../interface/llama-assistant-tool-message.interface';
import type { LlamaToolResultMessageInterface } from '../interface/llama-tool-result-message.interface';
import type { RNLlamaOAICompatibleMessage } from 'llama.rn';

export type LlamaFinanceMessage = RNLlamaOAICompatibleMessage | LlamaAssistantToolMessageInterface | LlamaToolResultMessageInterface;
