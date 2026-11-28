import type { AppleEventType } from '../../../modules/apple-foundation-models/src/apple-event.type';
import type { AppleFoundationModelsClientInterface } from '../../../modules/apple-foundation-models/src/apple-foundation-models-client.interface';
import type { FinanceChatModelError, FinanceChatModelEvent, FinanceToolExecutor } from '@budgie/ai';
import type * as Cause from 'effect/Cause';
import type * as Queue from 'effect/Queue';
import type * as Ref from 'effect/Ref';

export interface AppleRunInterface {
    readonly nativeModule: AppleFoundationModelsClientInterface;
    readonly output: Queue.Enqueue<FinanceChatModelEvent, FinanceChatModelError | Cause.Done>;
    readonly nativeEvents: Queue.Queue<AppleEventType>;
    readonly executeTool: FinanceToolExecutor;
    readonly text: Ref.Ref<string>;
    readonly contextTokens: number;
}
