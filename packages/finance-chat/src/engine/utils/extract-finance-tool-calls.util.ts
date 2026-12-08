import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyString, isString } from '@rnw-community/shared';

import { isPlainRecord } from '../type-guard/is-plain-record.type-guard';

import { stripFinanceChatThinking } from './strip-finance-chat-thinking.util';

import type { ExtractedFinanceToolCallInterface } from '../interface/extracted-finance-tool-call.interface';

const decodeJson = Schema.decodeOption(Schema.fromJsonString(Schema.Unknown));
const encodeJson = Schema.encodeOption(Schema.fromJsonString(Schema.Unknown));
const NAME_SEPARATOR_PATTERN = /[\s-]+/gu;

const normalizeToolNameKey = (name: string): string => name.trim().toUpperCase().replaceAll(NAME_SEPARATOR_PATTERN, '_');

const findBalancedJsonEnd = (source: string, start: number): number => {
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let index = start; index < source.length; index += 1) {
        const character = source[index];

        if (escaped) {
            escaped = false;
        } else if (inString) {
            escaped = character === '\\';
            inString = character !== '"';
        } else if (character === '"') {
            inString = true;
        } else if (character === '{') {
            depth += 1;
        } else if (character === '}') {
            depth -= 1;

            if (depth === 0) {
                return index;
            }
        }
    }

    return -1;
};

const scanBalancedJsonObjects = (source: string): readonly string[] => {
    const candidates: string[] = [];
    let cursor = 0;

    while (cursor < source.length) {
        const start = source.indexOf('{', cursor);

        if (start === -1) {
            break;
        }

        const end = findBalancedJsonEnd(source, start);

        if (end === -1) {
            cursor = start + 1;
        } else {
            candidates.push(source.slice(start, end + 1));
            cursor = end + 1;
        }
    }

    return candidates;
};

const formatArgumentsJson = (value: unknown): string => {
    if (!isDefined(value)) {
        return '{}';
    }

    if (isString(value)) {
        return isNotEmptyString(value.trim()) ? value.trim() : '{}';
    }

    return Option.getOrElse(encodeJson(value), () => '{}');
};

const unwrapToolCallRecord = (record: Record<string, unknown>): Record<string, unknown> => {
    if (isPlainRecord(record['function'])) {
        return record['function'];
    }

    if (isPlainRecord(record['tool_call'])) {
        return record['tool_call'];
    }

    return record;
};

const parseToolCallCandidate = (
    rawObject: string,
    canonicalByKey: ReadonlyMap<string, string>
): ExtractedFinanceToolCallInterface | null => {
    const decoded = decodeJson(rawObject);

    if (Option.isNone(decoded) || !isPlainRecord(decoded.value)) {
        return null;
    }

    const record = unwrapToolCallRecord(decoded.value);

    if (!isString(record['name'])) {
        return null;
    }

    const canonicalName = canonicalByKey.get(normalizeToolNameKey(record['name']));

    if (!isDefined(canonicalName)) {
        return null;
    }

    const rawArguments = isDefined(record['arguments']) ? record['arguments'] : record['parameters'];

    return {
        name: canonicalName,
        argumentsJson: formatArgumentsJson(rawArguments)
    };
};

export const extractFinanceToolCalls = (text: string, allowedToolNames: Iterable<string>): readonly ExtractedFinanceToolCallInterface[] => {
    const canonicalByKey = new Map<string, string>();

    for (const toolName of allowedToolNames) {
        canonicalByKey.set(normalizeToolNameKey(toolName), toolName);
    }

    return scanBalancedJsonObjects(stripFinanceChatThinking(text))
        .map(candidate => parseToolCallCandidate(candidate, canonicalByKey))
        .filter(isDefined);
};
