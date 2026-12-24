import type { AppleHistoryMessageInterface } from './apple-history-message.interface';
import type { AppleToolSpecInterface } from './apple-tool-spec.interface';

export interface AppleStartRequestInterface {
    readonly requestId: string;
    readonly instructions: string;
    readonly history: readonly AppleHistoryMessageInterface[];
    readonly prompt: string;
    readonly tools: readonly AppleToolSpecInterface[];
    readonly maxToolRounds: number;
    readonly maximumResponseTokens: number;
    readonly stream: boolean;
    readonly responseJsonSchema?: string;
    readonly temperature?: number;
}
