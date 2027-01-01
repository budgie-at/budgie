import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { FinanceChatToolEnum } from '../enum/finance-chat-tool.enum';
import { isPlainRecord } from '../type-guard/is-plain-record.type-guard';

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
    run: input => {
        const largestPurchase = name === FinanceChatToolEnum.FIND_TRANSACTIONS && isPlainRecord(input) && input['largest'] === true;

        return Schema.decodeUnknownEffect(parameters, { onExcessProperty: largestPurchase ? 'error' : 'ignore' })(input).pipe(
            Effect.flatMap(run)
        );
    }
});
