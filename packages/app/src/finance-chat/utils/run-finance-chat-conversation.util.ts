import { logAndContinue } from '@budgie/contracts';
import { FinanceChatConversationService } from '@budgie/finance-chat';
import * as Effect from 'effect/Effect';

import { appRuntime } from '../../@generic/runtime/app.runtime';

import type { Db } from '@budgie/contracts';

export const runFinanceChatConversation = <A, E>(
    use: (service: FinanceChatConversationService['Service']) => Effect.Effect<A, E, Db>
): void => {
    appRuntime.runFork(logAndContinue(Effect.flatMap(FinanceChatConversationService, use)));
};
