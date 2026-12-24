import { describe, expect, it } from '@effect/vitest';

import { FinanceChatToolEnum } from '../src/engine/enum/finance-chat-tool.enum';
import { extractFinanceToolCalls } from '../src/engine/utils/extract-finance-tool-calls.util';
import { isPendingFinanceToolCallStream } from '../src/engine/utils/is-pending-finance-tool-call-stream.util';
import { isRawFinanceToolCallOutput } from '../src/engine/utils/is-raw-finance-tool-call-output.util';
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

describe('isPendingFinanceToolCallStream', () => {
    it('flags pending JSON, fences, tags and embedded tool calls', () => {
        expect(isPendingFinanceToolCallStream('{')).toBe(true);
        expect(isPendingFinanceToolCallStream('  {"name": "NET_WORTH_AND_RUNWAY"}')).toBe(true);
        expect(isPendingFinanceToolCallStream('<')).toBe(true);
        expect(isPendingFinanceToolCallStream('<tool_')).toBe(true);
        expect(isPendingFinanceToolCallStream('<tool_call>{"name": "ACCOUNT_BALANCES"}')).toBe(true);
        expect(isPendingFinanceToolCallStream('```json\n{"name": "SPENDING_SUMMARY"}')).toBe(true);
        expect(isPendingFinanceToolCallStream('`')).toBe(true);
        expect(isPendingFinanceToolCallStream('[{"name": "ACCOUNT_BALANCES"}]')).toBe(true);
        expect(isPendingFinanceToolCallStream('<think>done</think> {"name": "NET_WORTH_AND_RUNWAY"}')).toBe(true);
        expect(isPendingFinanceToolCallStream('Let me check {"name": "ACCOUNT_BALANCES"}')).toBe(true);
        expect(isPendingFinanceToolCallStream('Let me check {"arguments":{}, "name": "ACCOUNT_BALANCES"}')).toBe(true);
        expect(isPendingFinanceToolCallStream('Let me check {"parameters":{}')).toBe(true);
        expect(isPendingFinanceToolCallStream('Checking "tool_call" now')).toBe(true);
    });

    it('allows normal prose and empty stripped thinking', () => {
        expect(isPendingFinanceToolCallStream('<think>only thinking')).toBe(false);
        expect(isPendingFinanceToolCallStream('You spent 120 € this month.')).toBe(false);
        expect(isPendingFinanceToolCallStream('Ви витратили 1 200 грн за цей місяць.')).toBe(false);
    });
});

describe('isRawFinanceToolCallOutput', () => {
    it('detects tagged, object, array and reordered JSON tool-call payloads', () => {
        expect(isRawFinanceToolCallOutput('{"name":"NET_WORTH_AND_RUNWAY"}')).toBe(true);
        expect(isRawFinanceToolCallOutput('[{"name":"NET_WORTH_AND_RUNWAY","arguments":{}}]')).toBe(true);
        expect(isRawFinanceToolCallOutput('Let me check {"arguments":{},"name":"ACCOUNT_BALANCES"}')).toBe(true);
        expect(isRawFinanceToolCallOutput('<tool_call>{"name":"SPENDING_SUMMARY"}</tool_call>')).toBe(true);
        expect(isRawFinanceToolCallOutput('{"function":{"name":"SPENDING_SUMMARY"}}')).toBe(true);
    });

    it('allows ordinary prose including bracketed account names', () => {
        expect(isRawFinanceToolCallOutput('[Main] has €170.00.')).toBe(false);
        expect(isRawFinanceToolCallOutput('You spent 120 € this month.')).toBe(false);
        expect(isRawFinanceToolCallOutput('<think>only thinking</think>')).toBe(false);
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

        expect(extractFinanceToolCalls('<tool_call>{"name": "NET_WORTH_AND_RUNWAY"}', ALLOWED_TOOLS)).toEqual([
            { name: FinanceChatToolEnum.NET_WORTH_AND_RUNWAY, argumentsJson: '{}' }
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
