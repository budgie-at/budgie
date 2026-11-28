import { logAndContinue } from '@budgie/contracts';
import * as Effect from 'effect/Effect';

import { appRuntime } from '../../@generic/runtime/app.runtime';
import { FinanceChatConversationService } from '../service/finance-chat-conversation.service';

export const askFinanceChat = (question: string): void => {
    appRuntime.runFork(logAndContinue(Effect.flatMap(FinanceChatConversationService, service => service.ask(question))));
};
