import * as Context from 'effect/Context';

import type { FinanceChatModelInterface } from '../interface/finance-chat-model.interface';

export class FinanceChatModel extends Context.Service<FinanceChatModel, FinanceChatModelInterface>()(
    '@budgie/finance-chat/FinanceChatModel'
) {}
