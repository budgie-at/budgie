import * as Context from 'effect/Context';

import type { FinanceToolDefinitionInterface } from '../interface/finance-tool-definition.interface';

export class FinanceToolset extends Context.Service<FinanceToolset, readonly FinanceToolDefinitionInterface[]>()(
    '@budgie/finance-chat/FinanceToolset'
) {}
