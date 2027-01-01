import { describe, expect, it } from '@effect/vitest';

import { FinanceChatToolEnum } from '../src/engine/enum/finance-chat-tool.enum';
import { extractFinanceToolCalls } from '../src/engine/utils/extract-finance-tool-calls.util';
import { stripFinanceChatThinking } from '../src/engine/utils/strip-finance-chat-thinking.util';

const ALLOWED_TOOLS = Object.values(FinanceChatToolEnum);

describe('stripFinanceChatThinking', () => {
    it('strips closed and unclosed thinking blocks', () => {
        expect(stripFinanceChatThinking('<think>step 1</think>Final answer')).toBe('Final answer');
        expect(stripFinanceChatThinking('<THINK>step 1</THINK>Mid<think>step 2</think>End')).toBe('MidEnd');
        expect(stripFinanceChatThinking('<think>still reasoning without closing tag')).toBe('');
        expect(stripFinanceChatThinking('Hello <think>trailing')).toBe('Hello ');
        expect(stripFinanceChatThinking('Plain answer')).toBe('Plain answer');
    });
});

describe('extractFinanceToolCalls', () => {
    it('extracts tool calls from closed and unclosed <tool_call> blocks', () => {
        expect(
            extractFinanceToolCalls(
                '<think>need spending</think><tool_call>{"name":"SPENDING_SUMMARY","arguments":{"period":"THIS_MONTH"}}</tool_call>',
                ALLOWED_TOOLS
            )
        ).toEqual([{ name: FinanceChatToolEnum.SPENDING_SUMMARY, argumentsJson: '{"period":"THIS_MONTH"}' }]);

        expect(extractFinanceToolCalls('<tool_call>{"name": "MONEY_CHECK"}', ALLOWED_TOOLS)).toEqual([
            { name: FinanceChatToolEnum.MONEY_CHECK, argumentsJson: '{}' }
        ]);
    });

    it('extracts tool calls from fenced JSON and bare JSON objects with parameters alias', () => {
        expect(
            extractFinanceToolCalls(
                '```json\n{"name": "spending_summary", "parameters": {"period": {"period": "LAST_N_DAYS", "days": 7}}}\n```',
                ALLOWED_TOOLS
            )
        ).toEqual([{ name: FinanceChatToolEnum.SPENDING_SUMMARY, argumentsJson: '{"period":{"period":"LAST_N_DAYS","days":7}}' }]);

        expect(extractFinanceToolCalls('{"name": "ACCOUNT_BALANCES"}\n{"name": "RECURRING_CHARGES"}', new Set(ALLOWED_TOOLS))).toEqual([
            { name: FinanceChatToolEnum.ACCOUNT_BALANCES, argumentsJson: '{}' },
            { name: FinanceChatToolEnum.RECURRING_CHARGES, argumentsJson: '{}' }
        ]);
    });

    it('handles stringified arguments, nested braces in strings and ignores unknown tools', () => {
        expect(
            extractFinanceToolCalls(
                '{"name": "FIND_TRANSACTIONS", "arguments": {"query": "cafe}bar"}} {"name": "UNKNOWN_TOOL", "arguments": {}}',
                ALLOWED_TOOLS
            )
        ).toEqual([{ name: FinanceChatToolEnum.FIND_TRANSACTIONS, argumentsJson: '{"query":"cafe}bar"}' }]);

        expect(extractFinanceToolCalls('{"name": "BUDGET_STATUS", "arguments": "{\\"budget\\":\\"Home\\"}"}', ALLOWED_TOOLS)).toEqual([
            { name: FinanceChatToolEnum.BUDGET_STATUS, argumentsJson: '{"budget":"Home"}' }
        ]);
    });

    it('treats an answer that is only a tool name as a call to that tool', () => {
        const accountBalancesCall = [{ name: FinanceChatToolEnum.ACCOUNT_BALANCES, argumentsJson: '{}' }];

        expect(extractFinanceToolCalls('ACCOUNT_BALANCES', ALLOWED_TOOLS)).toEqual(accountBalancesCall);
        expect(extractFinanceToolCalls('<Account Balances>', ALLOWED_TOOLS)).toEqual(accountBalancesCall);
        expect(extractFinanceToolCalls('ACCOUNT_BALANCES()', ALLOWED_TOOLS)).toEqual(accountBalancesCall);
        expect(extractFinanceToolCalls('Account balances: €5', ALLOWED_TOOLS)).toEqual([]);
        expect(extractFinanceToolCalls('Use ACCOUNT_BALANCES to see it.', ALLOWED_TOOLS)).toEqual([]);
    });

    it('reads the arguments written after a tool name', () => {
        expect(extractFinanceToolCalls('SPENDING_SUMMARY({"period":"THIS_MONTH"})', ALLOWED_TOOLS)).toEqual([
            { name: FinanceChatToolEnum.SPENDING_SUMMARY, argumentsJson: '{"period":"THIS_MONTH"}' }
        ]);
    });

    it('reads a call object written after a tool name and leaves prose with braces alone', () => {
        expect(
            extractFinanceToolCalls('SPENDING_SUMMARY {"name":"SPENDING_SUMMARY","arguments":{"period":"THIS_MONTH"}}', ALLOWED_TOOLS)
        ).toEqual([{ name: FinanceChatToolEnum.SPENDING_SUMMARY, argumentsJson: '{"period":"THIS_MONTH"}' }]);
        expect(extractFinanceToolCalls('Account balances: {Main} has €5.', ALLOWED_TOOLS)).toEqual([]);
    });

    it('ignores JSON objects inside <think> blocks', () => {
        expect(extractFinanceToolCalls('<think>Maybe {"name": "ACCOUNT_BALANCES"}</think>No tool needed here.', ALLOWED_TOOLS)).toEqual([]);
    });
});
