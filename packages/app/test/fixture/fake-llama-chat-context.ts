import * as Effect from 'effect/Effect';

import { emptyFn, isNotEmptyString } from '@rnw-community/shared';

import type { LlamaChatContext } from '../../src/ai/interface/llama-chat-context.type';

type CompletionParamsType = Parameters<LlamaChatContext['completion']>[0];
type CompletionResultType = Awaited<ReturnType<LlamaChatContext['completion']>>;
type FormattedChatType = Awaited<ReturnType<LlamaChatContext['getFormattedChat']>>;

const STOP_SETTLE_MS = 40;

const FORMATTED_CHAT: FormattedChatType = { type: 'llama-chat', prompt: 'formatted prompt', has_media: false };

export interface FakeCompletionStepInterface {
    readonly partials?: readonly string[];
    readonly result?: Partial<CompletionResultType>;
    readonly rejection?: string;
    readonly isPending?: boolean;
    readonly isStopRejected?: boolean;
}

const buildCompletionResult = (overrides: Partial<CompletionResultType> = {}): CompletionResultType => ({
    text: '',
    reasoning_content: '',
    tool_calls: [],
    content: '',
    chat_format: 0,
    tokens_predicted: 0,
    tokens_evaluated: 0,
    draft_tokens: 0,
    draft_tokens_accepted: 0,
    truncated: false,
    stopped_eos: true,
    stopped_word: '',
    stopped_limit: 0,
    stopping_word: '',
    context_full: false,
    interrupted: false,
    tokens_cached: 0,
    timings: {
        cache_n: 0,
        prompt_n: 0,
        prompt_ms: 0,
        prompt_per_token_ms: 0,
        prompt_per_second: 0,
        predicted_n: 0,
        predicted_ms: 0,
        predicted_per_token_ms: 0,
        predicted_per_second: 0
    },
    ...overrides
});

export const makeFakeLlamaChatContext = (steps: readonly FakeCompletionStepInterface[], promptTokens = 100) => {
    const completions: CompletionParamsType[] = [];
    const events: string[] = [];
    const state = { completionCount: 0, stopCount: 0, settleCount: 0, isStopRejected: false, resolvePending: emptyFn };

    const context: LlamaChatContext = {
        getFormattedChat: () => Promise.resolve(FORMATTED_CHAT),
        tokenize: () =>
            Promise.resolve({
                tokens: Array.from({ length: promptTokens }, (_, index) => index),
                has_media: false,
                bitmap_hashes: [],
                chunk_pos: [],
                chunk_pos_media: []
            }),
        completion: (params, callback) => {
            completions.push(params);

            const step = steps[state.completionCount];

            state.completionCount += 1;
            state.isStopRejected = step.isStopRejected === true;
            step.partials?.forEach(content => callback?.({ token: content, content }));

            if (step.isPending === true) {
                const pending = Promise.withResolvers<CompletionResultType>();

                state.resolvePending = () => {
                    state.settleCount += 1;
                    events.push('settled');
                    pending.resolve(buildCompletionResult({ interrupted: true }));
                };

                return pending.promise;
            }

            if (isNotEmptyString(step.rejection)) {
                return Promise.reject(new Error(step.rejection));
            }

            return Promise.resolve(buildCompletionResult(step.result));
        },
        stopCompletion: () => {
            state.stopCount += 1;
            Effect.runFork(Effect.sleep(STOP_SETTLE_MS).pipe(Effect.andThen(Effect.sync(() => void state.resolvePending()))));

            return state.isStopRejected ? Promise.reject(new Error('stop failed')) : Promise.resolve();
        }
    };

    return { context, completions, state, events };
};
