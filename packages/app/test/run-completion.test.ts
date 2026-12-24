import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { runCompletion } from '../src/ai/utils/run-completion.util';

import { makeFakeLlamaChatContext } from './fixture/fake-llama-chat-context';

it.effect('turns thinking off so a short answer is not spent on reasoning', () =>
    Effect.gen(function* () {
        const { context, completions } = makeFakeLlamaChatContext([{ result: { text: ' taxi ' } }]);

        expect(yield* runCompletion(context, 'Translate', 'таксі')).toBe('taxi');
        expect(completions[0]).toMatchObject({
            enable_thinking: false,
            messages: [
                { role: 'system', content: 'Translate' },
                { role: 'user', content: 'таксі' }
            ]
        });
    })
);
