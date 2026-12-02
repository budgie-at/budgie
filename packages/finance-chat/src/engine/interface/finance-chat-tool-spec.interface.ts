import type { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import type * as JsonSchema from 'effect/JsonSchema';

export interface FinanceChatToolSpecInterface {
    readonly name: FinanceChatToolEnum;
    readonly description: string;
    readonly parameters: JsonSchema.JsonSchema;
}
