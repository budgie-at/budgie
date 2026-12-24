import { AiInvokeError, GenerateOptionsInterface, stripThinkingTags } from '@budgie/ai';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { DEFAULT_MAX_TOKENS, GENERATION_CONFIG, STOP_TOKENS } from './ai-constants.util';

import type { LlamaChatContext } from '../interface/llama-chat-context.type';

export const runCompletion = Effect.fn('runCompletion')(function* (
    context: Pick<LlamaChatContext, 'completion'>,
    systemPrompt: string,
    userMessage: string,
    options?: GenerateOptionsInterface
) {
    const result = yield* Effect.tryPromise({
        try: () =>
            context.completion({
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userMessage }
                ],
                enable_thinking: false,
                n_predict: options?.maxNewTokens ?? DEFAULT_MAX_TOKENS,
                stop: STOP_TOKENS,
                ...GENERATION_CONFIG,
                ...(isDefined(options?.responseFormat) && {
                    response_format: {
                        json_schema: options.responseFormat.jsonSchema,
                        type: options.responseFormat.type
                    }
                }),
                ...(isDefined(options?.temperature) ? { temperature: options.temperature } : {})
            }),
        catch: cause => AiInvokeError.make({ cause })
    }).pipe(Effect.uninterruptible);

    if (result.interrupted && options?.throwOnInterrupt === true) {
        return yield* Effect.interrupt;
    }

    return stripThinkingTags(result.text.trim());
});
