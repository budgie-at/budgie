import { logAndContinue } from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import { appRuntime } from '../../@generic/runtime/app.runtime';
import { FinanceChatConversationService } from '../service/finance-chat-conversation.service';

import type { Db } from '@budgie/contracts';

export const runFinanceChatConversation = <A, E>(
    use: (service: FinanceChatConversationService['Service']) => Effect.Effect<A, E, Db>
): void => {
    appRuntime.runFork(logAndContinue(Effect.flatMap(FinanceChatConversationService, use)));
};
