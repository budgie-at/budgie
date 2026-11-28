import { FinanceChatModelEnum } from '@budgie/contracts';
import { describe, expect, it } from 'vitest';

import { recommendFinanceChatModel } from '../src/finance-chat/utils/recommend-finance-chat-model.util';

describe('recommendFinanceChatModel', () => {
    const CASES = [
        { isAvailable: true, isLanguageSupported: true, expected: FinanceChatModelEnum.APPLE_FOUNDATION },
        { isAvailable: true, isLanguageSupported: false, expected: FinanceChatModelEnum.QWEN_1_7B },
        { isAvailable: false, isLanguageSupported: true, expected: FinanceChatModelEnum.QWEN_1_7B },
        { isAvailable: false, isLanguageSupported: false, expected: FinanceChatModelEnum.QWEN_1_7B }
    ];

    for (const { isAvailable, isLanguageSupported, expected } of CASES) {
        it(`returns ${expected} when available=${String(isAvailable)} and language supported=${String(isLanguageSupported)}`, () => {
            expect(recommendFinanceChatModel({ isAvailable, isLanguageSupported })).toBe(expected);
        });
    }
});
