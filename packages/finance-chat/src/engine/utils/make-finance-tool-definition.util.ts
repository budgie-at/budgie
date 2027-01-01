import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import type { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import type { FinanceToolDefinitionInterface } from '../interface/finance-tool-definition.interface';
import type { FinanceToolResultInterface } from '../interface/finance-tool-result.interface';
import type { Db, DbError } from '@budgie/contracts';

export const makeFinanceToolDefinition = <ArgumentsSchema extends Schema.ConstraintDecoder<unknown>>(
    name: FinanceChatToolEnum,
    description: string,
    parameters: ArgumentsSchema,
    run: (args: ArgumentsSchema['Type']) => Effect.Effect<FinanceToolResultInterface, DbError, Db>
): FinanceToolDefinitionInterface => ({
    name,
    description,
    parameters,
    run: input => Schema.decodeUnknownEffect(parameters, { onExcessProperty: 'ignore' })(input).pipe(Effect.flatMap(run))
});
