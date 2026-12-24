import { logAndContinue } from '@budgie/contracts';

import { appRuntime } from '../../@generic/runtime/app.runtime';

import { withFinanceChatConversationService } from './with-finance-chat-conversation-service.util';

import type { Db } from '@budgie/contracts';
import type { FinanceChatConversationService } from '@budgie/finance-chat';
import type * as Effect from 'effect/Effect';

export const runFinanceChatConversation = <A, E>(
    use: (service: FinanceChatConversationService['Service']) => Effect.Effect<A, E, Db>
): void => {
    appRuntime.runFork(logAndContinue(withFinanceChatConversationService(use)));
};
