import { isNotEmptyString } from '@rnw-community/shared';

import { isRawFinanceToolCallOutput } from './is-raw-finance-tool-call-output.util';
import { stripFinanceChatThinking } from './strip-finance-chat-thinking.util';

const FENCE_PREFIX = '```';
const JSON_TOOL_CALL_OBJECT_PATTERN = /\{\s*"(?:name|arguments|parameters|function|tool_call)"/iu;

const startsWithPendingMarkup = (trimmed: string): boolean => {
    if (trimmed.startsWith('{') || trimmed.startsWith('[') || trimmed.startsWith('<')) {
        return true;
    }

    if (trimmed.startsWith('`')) {
        return FENCE_PREFIX.startsWith(trimmed) || trimmed.startsWith(FENCE_PREFIX);
    }

    return false;
};

export const isPendingFinanceToolCallStream = (text: string): boolean => {
    const trimmed = stripFinanceChatThinking(text).trimStart();

    if (!isNotEmptyString(trimmed)) {
        return false;
    }

    return startsWithPendingMarkup(trimmed) || JSON_TOOL_CALL_OBJECT_PATTERN.test(trimmed) || isRawFinanceToolCallOutput(trimmed);
};
