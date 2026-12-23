import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { isDefined, isNotEmptyString, isString } from '@rnw-community/shared';

import { isPlainRecord } from '../type-guard/is-plain-record.type-guard';

import { scanBalancedJsonObjects } from './scan-balanced-json-objects.util';
import { stripFinanceChatThinking } from './strip-finance-chat-thinking.util';

import type { ExtractedFinanceToolCallInterface } from '../interface/extracted-finance-tool-call.interface';

const decodeJson = Schema.decodeOption(Schema.fromJsonString(Schema.Unknown));
const encodeJson = Schema.encodeOption(Schema.fromJsonString(Schema.Unknown));
const NAME_SEPARATOR_PATTERN = /[\s-]+/gu;
const BARE_NAME_WRAPPER_PATTERN = /^[<[`]+|[>\]`.]+$/gu;

const normalizeToolNameKey = (name: string): string => name.trim().toUpperCase().replaceAll(NAME_SEPARATOR_PATTERN, '_');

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

    const stripped = stripFinanceChatThinking(text).trim();
    const bareName = canonicalByKey.get(normalizeToolNameKey(stripped.replaceAll(BARE_NAME_WRAPPER_PATTERN, '')));

    if (isDefined(bareName)) {
        return [{ name: bareName, argumentsJson: '{}' }];
    }

    return scanBalancedJsonObjects(stripped)
        .map(candidate => parseToolCallCandidate(candidate, canonicalByKey))
        .filter(isDefined);
};
