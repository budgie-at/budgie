import type { FinanceChatModelError } from './finance-chat-model-error.type';
import type { FinanceChatModelEvent } from './finance-chat-model-event.type';
import type { FinanceChatProfileInterface } from './finance-chat-profile.interface';
import type { FinanceChatRequestInterface } from './finance-chat-request.interface';
import type { FinanceToolExecutor } from './finance-tool-executor.type';
import type { Db } from '@budgie/contracts';
import type * as Effect from 'effect/Effect';
import type * as Stream from 'effect/Stream';

export interface FinanceChatModelInterface {
    readonly profile: Effect.Effect<FinanceChatProfileInterface, never, Db>;
    readonly respond: (
        request: FinanceChatRequestInterface,
        executeTool: FinanceToolExecutor
    ) => Stream.Stream<FinanceChatModelEvent, FinanceChatModelError, Db>;
    readonly countTokens: (text: string) => Effect.Effect<number, never, Db>;
}
