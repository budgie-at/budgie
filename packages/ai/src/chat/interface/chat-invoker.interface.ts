import type { AiInvokeError } from '../../@generic/error/ai-invoke.error';
import type { GenerateOptionsInterface } from '../../@generic/interface/generate-options.interface';
import type { Db } from '@budgie/contracts';
import type * as Effect from 'effect/Effect';

export interface ChatInvokerInterface {
    readonly isReady: Effect.Effect<boolean, never, Db>;
    generate(systemPrompt: string, userMessage: string, options?: GenerateOptionsInterface): Effect.Effect<string, AiInvokeError, Db>;
}
