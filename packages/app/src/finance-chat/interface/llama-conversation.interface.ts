import type { FinanceChatModelError, FinanceChatModelEvent, FinanceChatRequestInterface, FinanceToolExecutor } from '@budgie/finance-chat';
import type * as Cause from 'effect/Cause';
import type * as Queue from 'effect/Queue';

export interface LlamaConversationInterface {
    readonly request: FinanceChatRequestInterface;
    readonly executeTool: FinanceToolExecutor;
    readonly queue: Queue.Enqueue<FinanceChatModelEvent, FinanceChatModelError | Cause.Done>;
}
