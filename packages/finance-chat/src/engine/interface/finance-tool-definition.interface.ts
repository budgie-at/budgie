import type { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import type { FinanceToolResultInterface } from './finance-tool-result.interface';
import type { Db, DbError } from '@budgie/contracts';
import type * as Effect from 'effect/Effect';
import type * as Schema from 'effect/Schema';

export interface FinanceToolDefinitionInterface {
    readonly name: FinanceChatToolEnum;
    readonly description: string;
    readonly parameters: Schema.Constraint;
    readonly run: (input: unknown) => Effect.Effect<FinanceToolResultInterface, DbError | Schema.SchemaError, Db>;
}
