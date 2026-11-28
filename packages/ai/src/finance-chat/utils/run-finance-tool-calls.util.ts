import * as Effect from 'effect/Effect';
import * as Queue from 'effect/Queue';

import { FinanceChatEventEnum } from '../enum/finance-chat-event.enum';

import type { FinanceChatModelEvent } from '../interface/finance-chat-model-event.type';
import type { FinanceToolExecutor } from '../interface/finance-tool-executor.type';

interface ToolCallInterface {
    readonly id: string;
    readonly function: { readonly name: string; readonly arguments: string };
}

export const runFinanceToolCalls = <QueueFailure>(
    toolCalls: readonly ToolCallInterface[],
    queue: Queue.Enqueue<FinanceChatModelEvent, QueueFailure>,
    executeTool: FinanceToolExecutor
) =>
    Effect.forEach(toolCalls, call =>
        Effect.sync(() => Queue.offerUnsafe(queue, { type: FinanceChatEventEnum.TOOL_STARTED, tool: call.function.name })).pipe(
            Effect.andThen(executeTool(call.function.name, call.function.arguments)),
            Effect.map(output => ({ role: 'tool' as const, content: output, tool_call_id: call.id }))
        )
    );
