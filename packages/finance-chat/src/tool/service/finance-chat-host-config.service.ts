import * as Context from 'effect/Context';

import type { FinanceChatHostConfigInterface } from '../interface/finance-chat-host-config.interface';

export class FinanceChatHostConfig extends Context.Service<FinanceChatHostConfig, FinanceChatHostConfigInterface>()(
    '@budgie/finance-chat/FinanceChatHostConfig'
) {}
