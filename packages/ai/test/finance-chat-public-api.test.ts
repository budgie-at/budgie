import { describe, expect, it } from '@effect/vitest';

import {
    APPLE_FOUNDATION_FINANCE_CHAT_PROFILE,
    ChatContextExceededError,
    ChatGuardrailError,
    ChatGuardrailReasonEnum,
    ChatModelUnavailableError,
    ChatModelUnavailableReasonEnum,
    ChatTimeoutError,
    ChatTimeoutScopeEnum,
    FINANCE_CHAT_CHARACTERS_PER_TOKEN,
    FINANCE_CHAT_MAX_TOOL_CALLS,
    FinanceChatEventEnum,
    FinanceChatFallbackReasonEnum,
    FinanceChatModel,
    FinanceChatRoleEnum,
    FinanceChatService,
    FinanceChatToolEnum,
    FinancePeriodEnum,
    FinancePeriodSchema,
    FinanceToolset,
    makeFinanceToolDefinition,
    QWEN_1_7B_FINANCE_CHAT_PROFILE,
    UnsupportedLanguageError
} from '../src/index';

import type { FinanceChatProfileInterface } from '../src/index';

const ENUMS = [
    FinanceChatEventEnum,
    FinanceChatFallbackReasonEnum,
    FinanceChatRoleEnum,
    FinanceChatToolEnum,
    FinancePeriodEnum,
    ChatGuardrailReasonEnum,
    ChatModelUnavailableReasonEnum,
    ChatTimeoutScopeEnum
];

const promptAndToolBudget = (profile: FinanceChatProfileInterface): number =>
    profile.systemPromptTokens +
    profile.toolSchemaTokens +
    profile.historyTokens +
    profile.toolResultTokens * FINANCE_CHAT_MAX_TOOL_CALLS +
    profile.answerReserveTokens;

describe('finance chat public API', () => {
    it('matches the Apple Foundation profile to the spec budget table', () => {
        expect(APPLE_FOUNDATION_FINANCE_CHAT_PROFILE).toEqual({
            contextTokens: 4096,
            systemPromptTokens: 400,
            toolSchemaTokens: 600,
            historyTokens: 900,
            historyMaxTurns: 3,
            toolResultTokens: 250,
            toolResultMaxRows: 5,
            answerReserveTokens: 400
        });
    });

    it('matches the Qwen 1.7B profile to the spec budget table', () => {
        expect(QWEN_1_7B_FINANCE_CHAT_PROFILE).toEqual({
            contextTokens: 4096,
            systemPromptTokens: 400,
            toolSchemaTokens: 600,
            historyTokens: 1100,
            historyMaxTurns: 4,
            toolResultTokens: 300,
            toolResultMaxRows: 6,
            answerReserveTokens: 400
        });
    });

    it('keeps the prompt, schemas, history, every allowed tool result and the answer inside each profile context', () => {
        expect(promptAndToolBudget(APPLE_FOUNDATION_FINANCE_CHAT_PROFILE)).toBeLessThanOrEqual(
            APPLE_FOUNDATION_FINANCE_CHAT_PROFILE.contextTokens
        );
        expect(promptAndToolBudget(QWEN_1_7B_FINANCE_CHAT_PROFILE)).toBeLessThanOrEqual(QWEN_1_7B_FINANCE_CHAT_PROFILE.contextTokens);
    });

    it('uses three characters per token and three tool calls', () => {
        expect(FINANCE_CHAT_CHARACTERS_PER_TOKEN).toBe(3);
        expect(FINANCE_CHAT_MAX_TOOL_CALLS).toBe(3);
    });

    it('names every enum member after its own value', () => {
        for (const enumObject of ENUMS) {
            expect(Object.entries(enumObject).filter(([key, value]) => key !== value)).toEqual([]);
        }
    });

    it('lists the seven finance tools', () => {
        expect(Object.values(FinanceChatToolEnum)).toEqual([
            'SPENDING_SUMMARY',
            'COMPARE_PERIODS',
            'FIND_TRANSACTIONS',
            'BUDGET_STATUS',
            'RECURRING_CHARGES',
            'ACCOUNT_BALANCES',
            'NET_WORTH_AND_RUNWAY'
        ]);
    });

    it('lists the period presets the schema accepts', () => {
        expect(Object.values(FinancePeriodEnum)).toHaveLength(9);
        expect(FinancePeriodSchema).toBeDefined();
    });

    it('exposes the ports and the service under their package-scoped ids', () => {
        expect(FinanceChatModel.key).toBe('@budgie/ai/FinanceChatModel');
        expect(FinanceToolset.key).toBe('@budgie/ai/FinanceToolset');
        expect(FinanceChatService.key).toBe('@budgie/ai/FinanceChatService');
        expect(makeFinanceToolDefinition).toBeTypeOf('function');
    });

    it('creates the typed errors the adapters raise', () => {
        expect(ChatModelUnavailableError.make({ reason: ChatModelUnavailableReasonEnum.PLATFORM })._tag).toBe('ChatModelUnavailableError');
        expect(UnsupportedLanguageError.make({ language: 'uk' })._tag).toBe('UnsupportedLanguageError');
        expect(ChatContextExceededError.make({ contextTokens: 4096 })._tag).toBe('ChatContextExceededError');
        expect(ChatTimeoutError.make({ scope: ChatTimeoutScopeEnum.ROUND })._tag).toBe('ChatTimeoutError');
        expect(ChatGuardrailError.make({ reason: ChatGuardrailReasonEnum.GUARDRAIL })._tag).toBe('ChatGuardrailError');
    });
});
