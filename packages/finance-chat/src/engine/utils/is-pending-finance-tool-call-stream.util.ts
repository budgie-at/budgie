import { isNotEmptyString } from '@rnw-community/shared';

import { stripFinanceChatThinking } from './strip-finance-chat-thinking.util';

const TOOL_CALL_TAG_PREFIX = '<tool_call>';
const THINK_TAG_PREFIX = '<think>';
const FENCE_PREFIX = '```';
const TAG_START_PATTERN = /^<(?:tool_call|think)/iu;
const TOOL_CALL_TAG_PATTERN = /<tool_call/iu;
const JSON_NAME_OBJECT_PATTERN = /\{\s*"name"/iu;
const TOOL_CALL_KEY_PATTERN = /"tool_call"/iu;

const startsWithPendingMarkup = (trimmed: string): boolean => {
    const lower = trimmed.toLowerCase();

    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        return true;
    }

    if (trimmed.startsWith('<')) {
        return TOOL_CALL_TAG_PREFIX.startsWith(lower) || THINK_TAG_PREFIX.startsWith(lower) || TAG_START_PATTERN.test(trimmed);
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

    return (
        startsWithPendingMarkup(trimmed) ||
        TOOL_CALL_TAG_PATTERN.test(trimmed) ||
        JSON_NAME_OBJECT_PATTERN.test(trimmed) ||
        TOOL_CALL_KEY_PATTERN.test(trimmed)
    );
};
