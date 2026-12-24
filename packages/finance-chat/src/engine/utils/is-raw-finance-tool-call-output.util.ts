import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { isNotEmptyString, isString } from '@rnw-community/shared';

import { isPlainRecord } from '../type-guard/is-plain-record.type-guard';

import { scanBalancedJsonObjects } from './scan-balanced-json-objects.util';
import { stripFinanceChatThinking } from './strip-finance-chat-thinking.util';

const decodeJson = Schema.decodeOption(Schema.fromJsonString(Schema.Unknown));
const JSON_TOOL_CALL_PREFIX_PATTERN = /\{\s*"(?:name|arguments|parameters|function|tool_call)"\s*:/iu;

const hasToolCallNameField = (value: unknown): boolean =>
    isPlainRecord(value) && isString(value['name']) && isNotEmptyString(value['name'].trim());

const isToolCallJsonObject = (rawObject: string): boolean => {
    const decoded = decodeJson(rawObject);

    if (Option.isNone(decoded) || !isPlainRecord(decoded.value)) {
        return false;
    }

    return (
        hasToolCallNameField(decoded.value) ||
        hasToolCallNameField(decoded.value['function']) ||
        hasToolCallNameField(decoded.value['tool_call'])
    );
};

export const isRawFinanceToolCallOutput = (text: string): boolean => {
    const stripped = stripFinanceChatThinking(text).trim();

    if (!isNotEmptyString(stripped)) {
        return false;
    }

    const lower = stripped.toLowerCase();

    if (lower.includes('<tool_call') || lower.includes('"tool_call"')) {
        return true;
    }

    return JSON_TOOL_CALL_PREFIX_PATTERN.test(stripped) || scanBalancedJsonObjects(stripped).some(isToolCallJsonObject);
};
