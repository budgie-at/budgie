import type { LlamaContext } from 'llama.rn';

export type LlamaChatContext = Pick<LlamaContext, 'completion' | 'getFormattedChat' | 'tokenize' | 'stopCompletion'>;
