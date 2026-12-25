import { describe, expect, it } from 'bun:test';

import { AiLanguageModelEnum } from '@budgie/contracts';

import { recommendAiLanguageModel } from '../src/ai/utils/recommend-ai-language-model.util';

describe('recommendAiLanguageModel', () => {
    const CASES = [
        { isAvailable: true, isLanguageSupported: true, expected: AiLanguageModelEnum.APPLE_FOUNDATION },
        { isAvailable: true, isLanguageSupported: false, expected: AiLanguageModelEnum.QWEN_1_7B },
        { isAvailable: false, isLanguageSupported: true, expected: AiLanguageModelEnum.QWEN_1_7B },
        { isAvailable: false, isLanguageSupported: false, expected: AiLanguageModelEnum.QWEN_1_7B }
    ];

    for (const { isAvailable, isLanguageSupported, expected } of CASES) {
        it(`returns ${expected} when available=${String(isAvailable)} and language supported=${String(isLanguageSupported)}`, () => {
            expect(recommendAiLanguageModel({ isAvailable, isLanguageSupported })).toBe(expected);
        });
    }
});
